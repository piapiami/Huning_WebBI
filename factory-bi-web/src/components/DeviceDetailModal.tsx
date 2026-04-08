import React, { useState } from 'react';
import { Device } from '../types';
import { useDeviceTimeline } from '../hooks/useDevices';
import { TimelineChart } from './TimelineChart';
import { ParameterTrendModal } from './ParameterTrendModal';

interface DeviceDetailModalProps {
  device: Device;
  onClose: () => void;
}

export const DeviceDetailModal: React.FC<DeviceDetailModalProps> = ({ device, onClose }) => {
  const [timeRange, setTimeRange] = useState(24);
  const [selectedParam, setSelectedParam] = useState<string | null>(null);
  
  const { data: timeline, isLoading } = useDeviceTimeline(device.deviceId, timeRange);

  const getStatusText = (status: string): string => {
    const statusMap: Record<string, string> = {
      running: '生产中',
      waiting: '待生产',
      alarm: '报警',
    };
    return statusMap[status] || '待生产';
  };

  const getTimeLabel = (hours: number): string => {
    if (hours < 24) return `${hours}小时`;
    if (hours < 168) return `${Math.round(hours / 24)}天`;
    return `${Math.round(hours / 168)}周`;
  };

  const avgPassRate = device.parameters.length > 0 
    ? Math.round(device.parameters.reduce((sum, p) => sum + p.passRate, 0) / device.parameters.length)
    : 0;

  return (
    <>
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal-content" onClick={(e) => e.stopPropagation()}>
          <div style={{ padding: '20px', maxWidth: '700px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, color: 'var(--primary)' }}>
                {device.deviceName} ({device.deviceId})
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

            {/* Device Overview */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px', marginBottom: '20px' }}>
              <div style={{ textAlign: 'center', padding: '12px', background: 'var(--card)', borderRadius: '8px' }}>
                <div style={{ fontSize: '20px', fontWeight: '600', color: `var(--${device.status === 'running' ? 'green' : device.status === 'alarm' ? 'red' : 'yellow'})` }}>
                  {getStatusText(device.status)}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--muted)' }}>当前状态</div>
              </div>
              <div style={{ textAlign: 'center', padding: '12px', background: 'var(--card)', borderRadius: '8px' }}>
                <div style={{ fontSize: '20px', fontWeight: '600', color: 'var(--primary)' }}>
                  {Math.round(device.oee * 100)}%
                </div>
                <div style={{ fontSize: '12px', color: 'var(--muted)' }}>设备OEE</div>
              </div>
              <div style={{ textAlign: 'center', padding: '12px', background: 'var(--card)', borderRadius: '8px' }}>
                <div style={{ fontSize: '20px', fontWeight: '600', color: 'var(--green)' }}>
                  {device.workOrderCount}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--muted)' }}>本机工单</div>
              </div>
              <div style={{ textAlign: 'center', padding: '12px', background: 'var(--card)', borderRadius: '8px' }}>
                <div style={{ fontSize: '20px', fontWeight: '600', color: 'var(--primary)' }}>
                  {avgPassRate}%
                </div>
                <div style={{ fontSize: '12px', color: 'var(--muted)' }}>平均合格率</div>
              </div>
            </div>

            {/* Timeline */}
            <div className="timeline-container">
              <div className="timeline-header">
                <h4 style={{ margin: 0, fontSize: '16px' }}>运行状态时间轴</h4>
                <div className="timeline-controls">
                  <span style={{ fontSize: '12px', color: 'var(--muted)' }}>时间范围:</span>
                  <input
                    type="range"
                    className="time-slider"
                    min="6"
                    max="168"
                    value={timeRange}
                    step="6"
                    onChange={(e) => setTimeRange(parseInt(e.target.value))}
                  />
                  <span style={{ fontSize: '12px', fontWeight: '600' }}>
                    {getTimeLabel(timeRange)}
                  </span>
                </div>
              </div>

              {isLoading ? (
                <div style={{ height: '60px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  加载中...
                </div>
              ) : (
                <TimelineChart timeline={timeline} />
              )}

              <div style={{ display: 'flex', gap: '16px', fontSize: '12px', marginTop: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <div style={{ width: '12px', height: '12px', borderRadius: '2px', background: 'var(--green)' }}></div>
                  <span>生产中</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <div style={{ width: '12px', height: '12px', borderRadius: '2px', background: 'var(--yellow)' }}></div>
                  <span>待生产</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <div style={{ width: '12px', height: '12px', borderRadius: '2px', background: 'var(--red)' }}></div>
                  <span>报警</span>
                </div>
              </div>

              {timeline?.summary && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginTop: '8px' }}>
                  {Object.entries(timeline.summary).map(([status, minutes]) => {
                    const hours = (minutes / 60).toFixed(1);
                    const percent = Math.round((minutes / timeRange / 60) * 100);
                    return (
                      <div key={status} style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <span>{getStatusText(status)}: {hours}h ({percent}%)</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Parameters */}
            <h4 style={{ margin: '16px 0 8px 0' }}>
              关键参数详情: 
              <span style={{ fontSize: '12px', color: 'var(--muted)', fontWeight: 'normal', marginLeft: '8px' }}>
                点击参数查看历史趋势
              </span>
            </h4>
            <div style={{ maxHeight: '120px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: '6px' }}>
              {device.parameters.map((param, index) => {
                const rate = Math.round(param.passRate);
                const color = rate >= 95 ? 'var(--green)' : rate >= 85 ? 'var(--yellow)' : 'var(--red)';
                const bgColor = index % 2 === 0 ? '#f8f9fa' : '#ffffff';
                
                return (
                  <div
                    key={index}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      background: bgColor,
                      cursor: 'pointer',
                      transition: 'all 0.2s ease'
                    }}
                    onMouseOver={(e) => {
                      e.currentTarget.style.background = 'rgba(25,118,210,0.1)';
                    }}
                    onMouseOut={(e) => {
                      e.currentTarget.style.background = bgColor;
                    }}
                    onClick={() => setSelectedParam(param.name)}
                  >
                    <span style={{ color: '#333' }}>{param.name}</span>
                    <span style={{ fontWeight: '600', color }}>{rate}%</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {selectedParam && (
        <ParameterTrendModal
          deviceId={device.deviceId}
          deviceName={device.deviceName}
          paramName={selectedParam}
          onClose={() => setSelectedParam(null)}
        />
      )}
    </>
  );
};
