/**
 * DeviceCardV2 - 改进的设备状态卡片组件
 * 
 * 设计特点：
 * 1. 响应式尺寸 - 使用 CSS 变量和 clamp() 自动适配
 * 2. 固定比例 - 卡片宽度限制在 280-380px 范围内
 * 3. 呼吸灯效果 - 尺寸随分辨率自动缩放
 * 4. 饼图自适应 - 使用百分比尺寸
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Device } from '../types';
import { useDeviceTimelineByFilters } from '../hooks/useDevices';
import { useStore } from '../store/useStore';
import '../styles/device-status-prototype.css';

interface DeviceCardV2Props {
  device: Device;
  onClick?: () => void;
}

export const DeviceCardV2: React.FC<DeviceCardV2Props> = ({ device, onClick }) => {
  const pieRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { data: timeline } = useDeviceTimelineByFilters(device.deviceId, 'hour');
  const { schedule } = useStore();
  const [nowTick, setNowTick] = useState<number>(Date.now());

  // 计算工作时段
  const { todayStart, todayEnd } = useMemo(() => {
    const now = new Date();
    const [sh, sm] = schedule.start.split(':').map(n => parseInt(n, 10));
    const [eh, em] = schedule.end.split(':').map(n => parseInt(n, 10));
    const start = new Date(now); start.setHours(sh, sm, 0, 0);
    const end = new Date(now); end.setHours(eh, em, 0, 0);
    return { todayStart: start, todayEnd: end };
  }, [schedule.start, schedule.end]);

  // 每秒更新时间
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // 格式化持续时间
  const formatHMS = (s: number): string => {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };

  const displayDuration = useMemo(() => {
    const now = new Date(nowTick);
    if (now < todayStart || now > todayEnd) return '--:--:--';

    const ts = Date.parse(device.statusSince);
    if (isNaN(ts) || ts > now.getTime() || ts > todayEnd.getTime()) return '--:--:--';

    const start = new Date(Math.max(ts, todayStart.getTime()));
    const end = new Date(Math.min(now.getTime(), todayEnd.getTime()));
    const seconds = Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000));
    return formatHMS(seconds);
  }, [nowTick, todayStart, todayEnd, device.statusSince]);

  // 响应式饼图绘制
  useEffect(() => {
    const canvas = pieRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    // 获取容器实际尺寸
    const containerSize = Math.min(container.clientWidth, container.clientHeight);
    const size = containerSize || 80;
    
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size, size);

    const summary = (timeline?.summary || {}) as Record<string, number>;
    const minutes = {
      running: summary.running || 0,
      alarm: summary.alarm || 0,
      waiting: summary.waiting || 0,
    };
    const total = Object.values(minutes).reduce((s, v) => s + v, 0);

    const styles = getComputedStyle(document.documentElement);
    const getVar = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
    const parts = [
      { key: 'running' as const, color: getVar('--green', '#43a047') },
      { key: 'alarm' as const, color: getVar('--red', '#e53935') },
      { key: 'waiting' as const, color: getVar('--yellow', '#fbc02d') },
    ];

    const cx = size / 2, cy = size / 2, r = size / 2 - 4;

    if (total <= 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = getVar('--gray', '#9e9e9e');
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.fillStyle = '#666';
      ctx.font = `${Math.round(size * 0.14)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('—', cx, cy);
      return;
    }

    let startAngle = -Math.PI / 2;
    parts.forEach(p => {
      const value = minutes[p.key];
      const angle = (value / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, startAngle, startAngle + angle);
      ctx.closePath();
      ctx.fillStyle = p.color;
      ctx.fill();
      startAngle += angle;
    });

    // 中心孔
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();

    // 百分比标签
    ctx.fillStyle = '#666';
    ctx.font = `bold ${Math.round(size * 0.16)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const runPct = Math.round((minutes.running / total) * 100);
    ctx.fillText(`${runPct}%`, cx, cy);
  }, [timeline, containerRef.current?.clientWidth]);

  // 状态类名
  const validStatus = ['running', 'waiting', 'alarm'].includes(device.statusText);
  const statusClass = validStatus ? `status-${device.statusText}-v2` : 'status-waiting-v2';

  const getPassRateClass = (rate: number) => {
    if (rate >= 95) return 'high';
    if (rate >= 85) return 'medium';
    return 'low';
  };

  const shouldScroll = device.parameters.length > 3;

  return (
    <div className={`device-card-v2 ${statusClass}`} onClick={onClick}>
      {/* 头部：设备名 + 状态灯 */}
      <div className="device-header-v2">
        <div className="device-name-v2" title={device.deviceName}>
          {device.deviceName}
        </div>
        <div className="status-indicator-v2">
          <div className="status-light-v2" title={device.statusText} />
        </div>
      </div>

      {/* 指标区域：饼图 + 工单统计 */}
      <div className="device-metrics-v2">
        <div className="pie-chart-wrapper-v2" ref={containerRef}>
          <canvas ref={pieRef} />
        </div>
        <div className="metrics-stats-v2">
          <div className="metric-item-v2">
            <div className="metric-value-v2">{device.workOrderCount}</div>
            <div className="metric-label-v2">本机工单</div>
          </div>
        </div>
      </div>

      {/* 持续时长 */}
      <div className="duration-display-v2">
        <div className="duration-value-v2">{displayDuration}</div>
        <div className="duration-label-v2">持续时长</div>
      </div>

      {/* 参数滚动列表 */}
      {device.parameters.length > 0 && (
        <div className="parameters-container-v2">
          <div className={`parameters-list-v2 ${shouldScroll ? '' : 'paused'}`}>
            {device.parameters.map((param, index) => (
              <div key={index} className="param-item-v2">
                <span className="param-name-v2">{param.name}</span>
                <span className={`pass-rate-v2 ${getPassRateClass(param.passRate)}`}>
                  {Math.round(param.passRate)}%
                </span>
              </div>
            ))}
            {/* 复制一份用于无缝滚动 */}
            {shouldScroll && device.parameters.map((param, index) => (
              <div key={`dup-${index}`} className="param-item-v2">
                <span className="param-name-v2">{param.name}</span>
                <span className={`pass-rate-v2 ${getPassRateClass(param.passRate)}`}>
                  {Math.round(param.passRate)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
