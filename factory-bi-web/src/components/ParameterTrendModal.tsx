import React, { useRef, useEffect } from 'react';
import { useParameterTrendByFilters } from '../hooks/useDevices';
import { ParameterDataPoint } from '../types';
import { useStore } from '../store/useStore';

interface ParameterTrendModalProps {
  deviceId: number;
  deviceName: string;
  paramName: string;
  onClose: () => void;
}

export const ParameterTrendModal: React.FC<ParameterTrendModalProps> = ({
  deviceId,
  deviceName,
  paramName,
  onClose
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const { filters } = useStore();

  const { data: trendData, isLoading } = useParameterTrendByFilters(deviceId, paramName);

  useEffect(() => {
    if (trendData && canvasRef.current) {
      drawTrendChart(canvasRef.current, trendData.dataPoints, trendData.limits);
    }
  }, [trendData]);

  const drawTrendChart = (canvas: HTMLCanvasElement, dataPoints: ParameterDataPoint[], limits: any) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();

    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    canvas.style.width = rect.width + 'px';
    canvas.style.height = rect.height + 'px';
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;
    const padding = { top: 20, right: 40, bottom: 40, left: 60 };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;

    // Determine limits presence first (allow nulls)
    const hasUpper = typeof limits?.upperLimit === 'number' && isFinite(limits.upperLimit as number);
    const hasLower = typeof limits?.lowerLimit === 'number' && isFinite(limits.lowerLimit as number);

    // Calculate value range using available values only
    const valueCandidates: number[] = dataPoints.map(p => p.value);
    if (hasUpper) valueCandidates.push(Number(limits.upperLimit));
    if (hasLower) valueCandidates.push(Number(limits.lowerLimit));

    // If still empty, create a dummy range to render axes
    const baseMin = valueCandidates.length ? Math.min(...valueCandidates) : 0;
    const baseMax = valueCandidates.length ? Math.max(...valueCandidates) : 1;
    const minValue = baseMin - 2;
    const maxValue = baseMax + 2;
    const valueRange = Math.max(1e-6, maxValue - minValue);

    // Calculate time range (avoid 0 span)
    const timeStart = dataPoints.length ? new Date(dataPoints[0].timestamp).getTime() : Date.now() - 3600000;
    const timeEnd = dataPoints.length ? new Date(dataPoints[dataPoints.length - 1].timestamp).getTime() : Date.now();
    const timeSpan = Math.max(1, timeEnd - timeStart);

    // Clear canvas
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    // Draw grid lines
    ctx.strokeStyle = '#e5e5e5';
    ctx.lineWidth = 1;

    // Horizontal grid lines
    for (let i = 0; i <= 5; i++) {
      const y = padding.top + (chartHeight / 5) * i;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(padding.left + chartWidth, y);
      ctx.stroke();

      // Y-axis labels
      const value = maxValue - (valueRange / 5) * i;
      ctx.fillStyle = '#666';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(value.toFixed(1), padding.left - 10, y);
    }

    // Vertical grid lines
    for (let i = 0; i <= 6; i++) {
      const x = padding.left + (chartWidth / 6) * i;
      ctx.beginPath();
      ctx.moveTo(x, padding.top);
      ctx.lineTo(x, padding.top + chartHeight);
      ctx.stroke();

      // X-axis labels
      const time = new Date(timeStart + (timeSpan / 6) * i);
      const timeLabel = time.getHours().toString().padStart(2, '0') + ':' + 
                       time.getMinutes().toString().padStart(2, '0');
      ctx.fillStyle = '#666';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(timeLabel, x, padding.top + chartHeight + 10);
    }

    // Draw limit lines only when present (computed above)
    if (hasUpper || hasLower) {
      ctx.strokeStyle = '#e53935';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);

      if (hasUpper) {
        const upperY = padding.top + chartHeight - (((limits.upperLimit as number) - minValue) / valueRange) * chartHeight;
        ctx.beginPath();
        ctx.moveTo(padding.left, upperY);
        ctx.lineTo(padding.left + chartWidth, upperY);
        ctx.stroke();
      }

      if (hasLower) {
        const lowerY = padding.top + chartHeight - (((limits.lowerLimit as number) - minValue) / valueRange) * chartHeight;
        ctx.beginPath();
        ctx.moveTo(padding.left, lowerY);
        ctx.lineTo(padding.left + chartWidth, lowerY);
        ctx.stroke();
      }

      ctx.setLineDash([]);
    }

    // Draw data line
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#1976d2';

    ctx.beginPath();
    dataPoints.forEach((point, index) => {
      const x = padding.left + ((new Date(point.timestamp).getTime() - timeStart) / timeSpan) * chartWidth;
      const y = padding.top + chartHeight - ((point.value - minValue) / valueRange) * chartHeight;

      if (index === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.stroke();

    // Draw data points
    dataPoints.forEach(point => {
      const x = padding.left + ((new Date(point.timestamp).getTime() - timeStart) / timeSpan) * chartWidth;
      const y = padding.top + chartHeight - ((point.value - minValue) / valueRange) * chartHeight;

      ctx.beginPath();
      ctx.arc(x, y, 4, 0, 2 * Math.PI);
      ctx.fillStyle = point.isPass ? '#43a047' : '#e53935';
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
    });

    // Store data points for mouse interaction
    (canvas as any)._dataPoints = dataPoints.map(point => {
      const x = padding.left + ((new Date(point.timestamp).getTime() - timeStart) / timeSpan) * chartWidth;
      const y = padding.top + chartHeight - ((point.value - minValue) / valueRange) * chartHeight;
      return { ...point, x, y };
    });

    // Add legend (only present values)
    ctx.fillStyle = '#333';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'left';
    let legendX = padding.left;
    if (hasUpper) {
      ctx.fillText(`上限: ${limits.upperLimit} ${trendData?.unit || ''}`, legendX, 15);
      legendX += 150;
    }
    if (hasLower) {
      ctx.fillText(`下限: ${limits.lowerLimit} ${trendData?.unit || ''}`, legendX, 15);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const tooltip = tooltipRef.current;
    if (!canvas || !tooltip) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const dataPoints = (canvas as any)._dataPoints;
    if (dataPoints) {
      let hoveredPoint = null;
      for (const point of dataPoints) {
        const distance = Math.sqrt((x - point.x) ** 2 + (y - point.y) ** 2);
        if (distance <= 8) {
          hoveredPoint = point;
          break;
        }
      }

      if (hoveredPoint) {
        const time = new Date(hoveredPoint.timestamp);
        const timeStr = time.toLocaleDateString() + ' ' + 
                       time.getHours().toString().padStart(2, '0') + ':' + 
                       time.getMinutes().toString().padStart(2, '0');

        tooltip.innerHTML = `
          <div style="font-weight: 600; margin-bottom: 4px;">${timeStr}</div>
          <div style="margin-bottom: 2px;">数值: ${hoveredPoint.value} ${trendData?.unit || ''}</div>
          <div style="margin-bottom: 2px;">状态: ${hoveredPoint.isPass ? '合格' : '超差'}</div>
          <div style="color: #ffd700; font-size: 11px;">工单号: ${hoveredPoint.orderNumber}</div>
        `;

        tooltip.style.display = 'block';
        tooltip.style.left = (e.clientX + 10) + 'px';
        tooltip.style.top = (e.clientY - 10) + 'px';
        canvas.style.cursor = 'pointer';
      } else {
        tooltip.style.display = 'none';
        canvas.style.cursor = 'default';
      }
    }
  };

  const handleMouseLeave = () => {
    if (tooltipRef.current) {
      tooltipRef.current.style.display = 'none';
    }
    if (canvasRef.current) {
      canvasRef.current.style.cursor = 'default';
    }
  };



  return (
    <div className="modal-overlay" onClick={onClose} style={{ zIndex: 1100 }}>
      <div 
        className="modal-content" 
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '900px', width: '90vw', maxHeight: '80vh' }}
      >
        <div style={{ padding: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3 style={{ margin: 0, fontSize: '18px', color: 'var(--primary)' }}>
              {deviceName} - {paramName} 历史趋势
            </h3>
            <button 
              onClick={onClose}
              style={{ 
                background: 'none', 
                border: 'none', 
                fontSize: '24px', 
                cursor: 'pointer',
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              ×
            </button>
          </div>

          <div style={{ display: 'flex', gap: '16px', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap' }}>
            <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
              时间范围：{filters.from.toLocaleString()} ~ {filters.to.toLocaleString()}（跟随主筛选）
            </div>
            {trendData && (
              <div style={{ marginLeft: 'auto', fontSize: '12px', color: 'var(--muted)' }}>
                标称值: {trendData.limits.nominal} {trendData.unit} | 当前合格率: {Math.round(trendData.statistics.passRate)}%
              </div>
            )}
          </div>

          <div style={{ position: 'relative', height: '300px', background: '#fafafa', border: '1px solid var(--border)', borderRadius: '8px', margin: '16px 0', overflow: 'hidden' }}>
            {isLoading ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
                加载中...
              </div>
            ) : (
              <>
                <canvas
                  ref={canvasRef}
                  style={{ width: '100%', height: '100%' }}
                  onMouseMove={handleMouseMove}
                  onMouseLeave={handleMouseLeave}
                />
                {trendData && trendData.dataPoints && trendData.dataPoints.length === 0 && (
                  <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--muted)' }}>
                    暂无数据
                  </div>
                )}
              </>
            )}
            <div
              ref={tooltipRef}
              style={{
                position: 'absolute',
                background: 'rgba(0,0,0,0.8)',
                color: '#fff',
                padding: '8px 12px',
                borderRadius: '6px',
                fontSize: '12px',
                pointerEvents: 'none',
                zIndex: 1000,
                boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
                display: 'none'
              }}
            />
          </div>

          {trendData && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '12px', marginTop: '16px' }}>
              <div style={{ textAlign: 'center', padding: '12px', background: 'var(--card)', borderRadius: '6px' }}>
                <div style={{ fontSize: '18px', fontWeight: '600', marginBottom: '4px', color: 'var(--green)' }}>
                  {trendData.statistics.passPoints}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--muted)' }}>合格点数</div>
              </div>
              <div style={{ textAlign: 'center', padding: '12px', background: 'var(--card)', borderRadius: '6px' }}>
                <div style={{ fontSize: '18px', fontWeight: '600', marginBottom: '4px', color: 'var(--red)' }}>
                  {trendData.statistics.failPoints}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--muted)' }}>超差点数</div>
              </div>
              <div style={{ textAlign: 'center', padding: '12px', background: 'var(--card)', borderRadius: '6px' }}>
                <div style={{ fontSize: '18px', fontWeight: '600', marginBottom: '4px', color: 'var(--primary)' }}>
                  {Math.round(trendData.statistics.passRate)}%
                </div>
                <div style={{ fontSize: '12px', color: 'var(--muted)' }}>合格率</div>
              </div>
              <div style={{ textAlign: 'center', padding: '12px', background: 'var(--card)', borderRadius: '6px' }}>
                <div style={{ fontSize: '18px', fontWeight: '600', marginBottom: '4px' }}>
                  {trendData.statistics.average.toFixed(2)}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--muted)' }}>平均值 {trendData.unit}</div>
              </div>
              <div style={{ textAlign: 'center', padding: '12px', background: 'var(--card)', borderRadius: '6px' }}>
                <div style={{ fontSize: '18px', fontWeight: '600', marginBottom: '4px' }}>
                  {trendData.statistics.maximum.toFixed(2)}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--muted)' }}>最大值 {trendData.unit}</div>
              </div>
              <div style={{ textAlign: 'center', padding: '12px', background: 'var(--card)', borderRadius: '6px' }}>
                <div style={{ fontSize: '18px', fontWeight: '600', marginBottom: '4px' }}>
                  {trendData.statistics.minimum.toFixed(2)}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--muted)' }}>最小值 {trendData.unit}</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
