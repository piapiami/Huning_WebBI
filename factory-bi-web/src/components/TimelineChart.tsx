import React from 'react';
import { DeviceTimeline } from '../types';

interface TimelineChartProps {
  timeline?: DeviceTimeline;
}

export const TimelineChart: React.FC<TimelineChartProps> = ({ timeline }) => {
  if (!timeline || !timeline.timeline.length) {
    return (
      <div className="timeline-chart" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ color: 'var(--muted)' }}>暂无数据</span>
      </div>
    );
  }

  const totalMinutes = timeline.timeline.reduce((sum, segment) => sum + segment.durationMinutes, 0);
  
  const getStatusColor = (status: string): string => {
    const colorMap: Record<string, string> = {
      running: 'var(--green)',
      waiting: 'var(--yellow)',
      alarm: 'var(--red)',
    };
    return colorMap[status] || 'var(--yellow)';
  };

  const getStatusText = (status: string): string => {
    const statusMap: Record<string, string> = {
      running: '生产中',
      waiting: '待生产',
      alarm: '报警',
    };
    return statusMap[status] || '待生产';
  };

  return (
    <div className="timeline-chart">
      {timeline.timeline.map((segment, index) => {
        const widthPercent = (segment.durationMinutes / totalMinutes) * 100;
        const leftPercent = timeline.timeline
          .slice(0, index)
          .reduce((sum, s) => sum + (s.durationMinutes / totalMinutes) * 100, 0);
        
        return (
          <div
            key={index}
            className="timeline-segment"
            style={{
              left: `${leftPercent}%`,
              width: `${widthPercent}%`,
              background: getStatusColor(segment.status)
            }}
            title={`${getStatusText(segment.status)}: ${(segment.durationMinutes / 60).toFixed(1)}小时`}
          />
        );
      })}
    </div>
  );
};
