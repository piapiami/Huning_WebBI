import React from 'react';
import { useOverviewStats } from '../hooks/useDevices';
import { TimeFilter } from './TimeFilter';
import { DeviceFilter } from './DeviceFilter';
import { useQueryClient } from '@tanstack/react-query';

export const OverviewPage: React.FC = () => {
  const { data: stats, isLoading, error } = useOverviewStats();
  const queryClient = useQueryClient();

  const handleTimeFilterChange = (from: Date, to: Date) => {
    // Invalidate and refetch all related queries when time filter changes
    queryClient.invalidateQueries({ queryKey: ['overview-stats'] });
    queryClient.invalidateQueries({ queryKey: ['devices'] });
    queryClient.invalidateQueries({ queryKey: ['islands'] });
  };

  const handleDeviceFilterChange = (deviceIds: number[]) => {
    // Invalidate and refetch all related queries when device filter changes
    queryClient.invalidateQueries({ queryKey: ['overview-stats'] });
    queryClient.invalidateQueries({ queryKey: ['devices'] });
    queryClient.invalidateQueries({ queryKey: ['islands'] });
  };

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '400px' }}>
        <div>加载中...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '400px' }}>
        <div style={{ color: 'var(--red)' }}>加载失败，请稍后重试</div>
      </div>
    );
  }

  if (!stats) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '400px' }}>
        <div>暂无数据</div>
      </div>
    );
  }

  return (
    <div>
      {/* Time Filter */}
      <TimeFilter onFilterChange={handleTimeFilterChange} />

      {/* Device Filter */}
      <DeviceFilter onFilterChange={handleDeviceFilterChange} />

      {/* KPI Panel */}
      <div className="kpi-panel">
        <div className="kpi-card">
          <div className="kpi-value" style={{ color: 'var(--primary)' }}>
            {stats.kpi.total}
          </div>
          <div className="kpi-label">设备总数</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-value" style={{ color: 'var(--green)' }}>
            {stats.kpi.running}
          </div>
          <div className="kpi-label">生产中</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-value" style={{ color: 'var(--yellow)' }}>
            {stats.kpi.waiting}
          </div>
          <div className="kpi-label">待生产</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-value" style={{ color: 'var(--red)' }}>
            {stats.kpi.alarm}
          </div>
          <div className="kpi-label">报警</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-value" style={{ color: 'var(--primary)' }}>
            {Math.round(stats.kpi.oeeAvg)}%
          </div>
          <div className="kpi-label">平均OEE</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-value" style={{ color: 'var(--green)' }}>
            {stats.kpi.workOrderTotal}
          </div>
          <div className="kpi-label">工单总数</div>
        </div>
      </div>

      {/* Islands Summary */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))', gap: '24px' }}>
        {/* Islands Status */}
        <div style={{ background: 'var(--background)', border: '1px solid var(--border)', borderRadius: '12px', padding: '20px' }}>
          <h3 style={{ margin: '0 0 16px 0', color: 'var(--primary)' }}>工序岛状态分布</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {stats.islands.map((island, index) => (
              <div key={index} style={{ padding: '12px', background: 'var(--card)', borderRadius: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontWeight: '600' }}>{island.islandName}</span>
                  <span style={{ fontSize: '14px', color: 'var(--muted)' }}>
                    {island.devices} 台设备
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', fontSize: '12px' }}>
                  <div style={{ textAlign: 'center', padding: '4px', background: 'rgba(67,160,71,0.1)', borderRadius: '4px' }}>
                    <div style={{ fontWeight: '600', color: 'var(--green)' }}>{island.running}</div>
                    <div>生产中</div>
                  </div>
                  <div style={{ textAlign: 'center', padding: '4px', background: 'rgba(251,192,45,0.1)', borderRadius: '4px' }}>
                    <div style={{ fontWeight: '600', color: 'var(--yellow)' }}>{island.waiting}</div>
                    <div>待生产</div>
                  </div>
                  <div style={{ textAlign: 'center', padding: '4px', background: 'rgba(229,57,53,0.1)', borderRadius: '4px' }}>
                    <div style={{ fontWeight: '600', color: 'var(--red)' }}>{island.alarm}</div>
                    <div>报警</div>
                  </div>
                </div>
                <div style={{ marginTop: '8px', textAlign: 'center', fontSize: '14px' }}>
                  <span style={{ color: 'var(--muted)' }}>平均OEE: </span>
                  <span style={{ fontWeight: '600', color: 'var(--primary)' }}>
                    {Math.round(island.avgOEE)}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Top Devices */}
        <div style={{ background: 'var(--background)', border: '1px solid var(--border)', borderRadius: '12px', padding: '20px' }}>
          <h3 style={{ margin: '0 0 16px 0', color: 'var(--primary)' }}>报警设备排行</h3>
          {stats.top.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {stats.top.map((device, index) => (
                <div key={index} style={{ 
                  display: 'flex', 
                  justifyContent: 'space-between', 
                  alignItems: 'center',
                  padding: '12px', 
                  background: 'var(--card)', 
                  borderRadius: '8px',
                  borderLeft: `4px solid ${device.status === 'alarm' ? 'var(--red)' : 'var(--gray)'}`
                }}>
                  <div>
                    <div style={{ fontWeight: '600', marginBottom: '4px' }}>
                      {device.deviceName}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
                      {device.islandName}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ 
                      fontSize: '14px', 
                      fontWeight: '600',
                      color: device.status === 'alarm' ? 'var(--red)' : 'var(--gray)'
                    }}>
                      {device.status === 'alarm' ? '报警' : '待机'}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
                      {Math.floor(device.durationMinutes / 60)}h {device.durationMinutes % 60}m
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ 
              display: 'flex', 
              justifyContent: 'center', 
              alignItems: 'center', 
              height: '200px',
              color: 'var(--muted)'
            }}>
              当前无报警设备
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
