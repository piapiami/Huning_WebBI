import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useDeviceTimelineRange } from '../hooks/useDevices';
import { useStore } from '../store/useStore';
import { DateTimePicker } from './DateTimePicker';

interface Props {
  deviceId: number;
  deviceName: string;
  onClose: () => void;
  from?: Date;
  to?: Date;
}

const STATUS_COLORS: Record<string, string> = {
  running: '#2e7d32', // 绿色 生产中
  alarm: '#e53935',   // 红色 报警
  waiting: '#fbc02d', // 黄色 待生产
};

const DEFAULT_LOOKBACK_DAYS = 30;
const MIN_LOOKBACK_DAYS = 1;
const MAX_LOOKBACK_DAYS = 365;

const normalizeLookbackDays = (value: unknown): number => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_LOOKBACK_DAYS;
  const rounded = Math.trunc(parsed);
  return Math.min(MAX_LOOKBACK_DAYS, Math.max(MIN_LOOKBACK_DAYS, rounded));
};

const buildDefaultTimelineRange = (lookbackDays: number): { from: Date; to: Date } => {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - normalizeLookbackDays(lookbackDays));
  return { from, to };
};

export const DeviceStatusModal: React.FC<Props> = ({ deviceId, deviceName, onClose, from, to }) => {
  const { schedule } = useStore();

  // 默认加载近N天（N来自系统配置），截止时间固定为“当前系统时间”
  const defaultRange = useMemo(() => {
    void from;
    void to;
    return buildDefaultTimelineRange(schedule.statusDistributionDefaultDays ?? DEFAULT_LOOKBACK_DAYS);
  }, [from, to, schedule.statusDistributionDefaultDays]);
  const [localFrom, setLocalFrom] = useState<Date>(defaultRange.from);
  const [localTo, setLocalTo] = useState<Date>(defaultRange.to);
  const [pickerOpen, setPickerOpen] = useState(false);

  // 应用时间筛选的处理函数
  const handleApplyTimeFilter = (newFrom: Date, newTo: Date) => {
    setLocalFrom(newFrom);
    setLocalTo(newTo);
    setPickerOpen(false);
  };

  // 使用本地时间范围查询
  const { data, isLoading } = useDeviceTimelineRange(deviceId, localFrom, localTo, 'hour');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState<number>(800);
  const [startIndex, setStartIndex] = useState<number>(0);

  // Track container width for responsive drawing
  useEffect(() => {
    const el = chartContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0].contentRect.width;
      setContainerWidth(Math.max(0, Math.floor(w)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Slider visible count derived from container width
  const visibleCountForSlider = useMemo(() => {
    const chartW = Math.max(0, (containerWidth || 0) - 48 - 20);
    const per = 64;
    return Math.max(1, Math.floor(chartW / per));
  }, [containerWidth]);


  const buckets = useMemo(() => {
    // 将时间线聚合到“按天”的堆叠柱状图数据，且严格限制在“每日的工作时段”内，防止超过单日上限
    if (!data) return [] as Array<{ day: string; running: number; alarm: number; waiting: number }>;
    const map: Record<string, { running: number; alarm: number; waiting: number }> = {};

    // 工具：格式化本地日期键 YYYY-MM-DD
    const dayKeyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    const makeDayWorkWindow = (d: Date) => {
      const s = new Date(d); s.setHours(0,0,0,0);
      const [sh, sm] = schedule.start.split(':').map(n=>parseInt(n,10));
      const [eh, em] = schedule.end.split(':').map(n=>parseInt(n,10));
      const dayStart = new Date(s); dayStart.setHours(sh, sm, 0, 0);
      const dayEnd = new Date(s); dayEnd.setHours(eh, em, 0, 0);
      return { dayStart, dayEnd };
    };

    for (const seg of data.timeline) {
      let segStart = new Date(seg.startTime);
      let segEnd = new Date(seg.endTime || seg.startTime);
      if (segEnd <= segStart) continue;

      // 遍历跨越的每一天，并切到当天工作时段交集
      const dayCursor = new Date(segStart); dayCursor.setHours(0,0,0,0);
      const lastDay = new Date(segEnd); lastDay.setHours(0,0,0,0);
      for (let d = new Date(dayCursor); d <= lastDay; d.setDate(d.getDate()+1)) {
        const { dayStart, dayEnd } = makeDayWorkWindow(d);
        // 与分段取交集
        const start = new Date(Math.max(segStart.getTime(), dayStart.getTime()));
        const end = new Date(Math.min(segEnd.getTime(), dayEnd.getTime()));
        if (end <= start) continue;
        const hours = (end.getTime() - start.getTime()) / 3600000; // 精确小时，不四舍五入
        const key = dayKeyOf(d);
        if (!map[key]) map[key] = { running: 0, alarm: 0, waiting: 0 };
        const normalizedStatus = seg.status === 'running' || seg.status === 'alarm' || seg.status === 'waiting'
          ? seg.status
          : 'waiting';
        map[key][normalizedStatus] += hours;
      }
    }

    // 输出按日期倒序（最新日期在前）
    return Object.entries(map)
      .sort(([a],[b]) => b.localeCompare(a))
      .map(([day, v]) => ({ day, ...v }));
  }, [data, schedule.start, schedule.end]);

  // Clamp startIndex when data/size changes (placed after buckets is defined)
  useEffect(() => {
    const maxStart = Math.max(0, buckets.length - visibleCountForSlider);
    if (startIndex > maxStart) setStartIndex(maxStart);
  }, [buckets.length, visibleCountForSlider, startIndex]);

  // 时间范围变化后回到最新日期（倒序列表的起点）
  useEffect(() => {
    setStartIndex(0);
  }, [localFrom, localTo]);

  useEffect(() => {
    if (!canvasRef.current || !buckets.length) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');


    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = containerWidth || canvas.getBoundingClientRect().width || 800;
    const height = canvas.getBoundingClientRect().height || 380;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 增大顶部留白，避免图例与坐标/文字重叠
    const padding = { top: 48, right: 20, bottom: 64, left: 48 };
    const chartW = width - padding.left - padding.right;
    const chartH = height - padding.top - padding.bottom;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    // 图例底色条，提升可读性
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillRect(0, 0, width, padding.top - 8);

    // 可视区域内最多显示多少个柱
    const idealPerBar = 64; // 每个柱+间距的理想像素
    const visibleCount = Math.max(1, Math.floor(chartW / idealPerBar));
    const per = chartW / visibleCount;
    const barW = Math.max(18, Math.min(60, Math.floor(per * 0.6)));
    const gap = Math.max(8, Math.floor(per - barW));

    // y 轴最大小时数（向上取整）
    const yMax = Math.max(1, Math.ceil(Math.max(...buckets.map(b => b.running + b.alarm + b.waiting))));

    // 动态Y轴网格与刻度，防重叠
    ctx.strokeStyle = '#e5e5e5';
    ctx.lineWidth = 1;
    const maxTicks = Math.max(3, Math.floor(chartH / 28));
    const step = Math.max(1, Math.ceil(yMax / maxTicks));
    const yTicks = Math.ceil(yMax / step);
    const yGridMax = step * yTicks;
    for (let i = 0; i <= yTicks; i++) {
      const value = i * step;
      const y = padding.top + chartH - (value / yGridMax) * chartH;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(padding.left + chartW, y);
      ctx.stroke();
      ctx.fillStyle = '#666';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${value}h`, padding.left - 6, y);
    }

    const maxStart = Math.max(0, buckets.length - visibleCount);
    const start = Math.max(0, Math.min(startIndex, maxStart));

    // 计算标签步长，避免重叠
    const labelStep = Math.max(1, Math.ceil(visibleCount / Math.max(1, Math.floor(chartW / 64))));

    // 绘制柱子（堆叠）
    for (let i = 0; i < visibleCount; i++) {
      const b = buckets[start + i];
      if (!b) break;
      const x = padding.left + i * (barW + gap);
      let yBase = padding.top + chartH;
      const parts: Array<{ key: keyof typeof STATUS_COLORS; value: number }> = [
        { key: 'running', value: b.running },
        { key: 'alarm', value: b.alarm },
        { key: 'waiting', value: b.waiting },
      ];
      const total = parts.reduce((s, p) => s + p.value, 0) || 1;
      parts.forEach(p => {
        const h = (p.value / yMax) * chartH;
        yBase -= h;
        ctx.fillStyle = STATUS_COLORS[p.key];
        ctx.fillRect(x, yBase, barW, h);
        const pct = Math.round((p.value / total) * 100);
        if (pct >= 6 && h > 18) {
          ctx.fillStyle = '#111';
          ctx.font = '11px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${pct}%`, x + barW / 2, yBase + h / 2);
        }
      });

      // X 轴标签
      if (i % labelStep === 0) {
        const label = b.day.slice(5);
        ctx.fillStyle = '#666';
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(label, x + barW / 2, padding.top + chartH + 8);
      }
    }


  }, [buckets, startIndex, containerWidth]);

  return (
    <div className="modal-overlay" onClick={onClose} style={{ zIndex: 1100 }}>
      <div
        className="modal-content"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '1100px', width: '95vw', maxHeight: '85vh' }}
      >
        <div style={{ padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <h3 style={{ margin: 0, fontSize: 18, color: 'var(--primary)' }}>{deviceName} - 运行状态分布</h3>
            <button
              onClick={onClose}
              style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', width: 32, height: 32 }}
            >
              ×
            </button>
          </div>

          {/* 时间筛选器 */}
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12, padding: '8px 12px', background: 'var(--card)', borderRadius: 8 }}>
            <span style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>时间范围：</span>
            <span style={{ fontSize: 13, color: '#333' }}>
              {localFrom.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })} {localFrom.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
              {' ~ '}
              {localTo.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })} {localTo.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
            </span>
            <button
              className="text-button"
              onClick={() => setPickerOpen(true)}
              style={{ marginLeft: 'auto' }}
            >
              调整时间
            </button>
          </div>

          {/* 固定在画布上方的图例，避免任何遮挡问题 */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', margin: '4px 0 8px 0' }}>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>状态图例：</span>
            {[
              { label: '生产中', color: STATUS_COLORS.running },
              { label: '待机',   color: STATUS_COLORS.waiting },
              { label: '报警',   color: STATUS_COLORS.alarm },
            ].map(item => (
              <span key={item.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 12, height: 12, borderRadius: 2, background: item.color, display: 'inline-block' }} />
                <span style={{ fontSize: 12, color: '#333' }}>{item.label}</span>
              </span>
            ))}
          </div>


          <div ref={chartContainerRef} style={{ position: 'relative', height: 380, background: '#fafafa', border: '1px solid var(--border)', borderRadius: 8 }}>
            {isLoading ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>加载中...</div>
            ) : (
              buckets.length === 0 ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--muted)' }}>暂无数据</div>
              ) : (
                <canvas ref={canvasRef} style={{ width: '100%', height: '100%' }} />
              )
            )}
          </div>
          {buckets.length > visibleCountForSlider && (
            <div style={{ marginTop: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>
                <span>最新</span>
                <span>拖动查看更早历史</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0, buckets.length - visibleCountForSlider)}
                value={Math.min(startIndex, Math.max(0, buckets.length - visibleCountForSlider))}

                onChange={(e) => setStartIndex(parseInt(e.target.value))}
                style={{ width: '100%' }}
              />
            </div>
          )}
        </div>
      </div>

      {/* 日期时间选择器 */}
      {pickerOpen && (
        <DateTimePicker
          from={localFrom}
          to={localTo}
          onApply={handleApplyTimeFilter}
          onCancel={() => setPickerOpen(false)}
        />
      )}
    </div>
  );
};
