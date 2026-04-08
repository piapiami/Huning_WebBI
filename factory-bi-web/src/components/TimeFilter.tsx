import { useState, useEffect } from 'react';
import { useStore } from '../store/useStore';

export interface TimeFilterProps {
  onFilterChange?: (from: Date, to: Date) => void;
}

export const TimeFilter: React.FC<TimeFilterProps> = ({ onFilterChange }) => {
  const { filters, setFilters } = useStore();
  const [customMode, setCustomMode] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [fromTime, setFromTime] = useState('');
  const [toDate, setToDate] = useState('');
  const [toTime, setToTime] = useState('');

  // DateTime picker modal state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [activeTarget, setActiveTarget] = useState<'from' | 'to'>('from');
  const [tempFrom, setTempFrom] = useState<Date>(new Date(filters.from));
  const [tempTo, setTempTo] = useState<Date>(new Date(filters.to));
  // Separate view months for cross-month selection
  const [viewMonthFrom, setViewMonthFrom] = useState<Date>(new Date(filters.from.getFullYear(), filters.from.getMonth(), 1));
  const [viewMonthTo, setViewMonthTo] = useState<Date>(new Date(filters.to.getFullYear(), filters.to.getMonth(), 1));

  useEffect(() => {
    const formatDate = (date: Date) => date.toISOString().split('T')[0];
    const formatTime = (date: Date) => date.toTimeString().split(' ')[0].substring(0, 5);

    setFromDate(formatDate(filters.from));
    setFromTime(formatTime(filters.from));
    setToDate(formatDate(filters.to));
    setToTime(formatTime(filters.to));
  }, [filters.from, filters.to]);

  const handlePresetFilter = (preset: string) => {
    const now = new Date();
    let from: Date;
    let to: Date = now;

    switch (preset) {
      case 'last-week':
        from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case 'last-month':
        from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      case 'last-quarter':
        from = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
        break;
      case 'today':
        from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        break;
      case 'yesterday':
        const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        from = new Date(yesterday.getFullYear(), yesterday.getMonth(), yesterday.getDate());
        to = new Date(yesterday.getFullYear(), yesterday.getMonth(), yesterday.getDate(), 23, 59, 59);
        break;
      default:
        from = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    }

    setFilters({ from, to });
    setCustomMode(false);
    onFilterChange?.(from, to);
  };

  const handleCustomFilter = () => {
    if (!fromDate || !fromTime || !toDate || !toTime) {
      alert('请填写完整的起止时间');
      return;
    }

    const from = new Date(`${fromDate}T${fromTime}:00`);
    const to = new Date(`${toDate}T${toTime}:00`);

    if (from >= to) {
      alert('开始时间必须早于结束时间');
      return;
    }

    if (to > new Date()) {
      alert('结束时间不能超过当前时间');
      return;
    }

    setFilters({ from, to });
    onFilterChange?.(from, to);
  };

  const getCurrentFilterText = () => {
    const now = new Date();
    const diffMs = now.getTime() - filters.from.getTime();
    const diffDays = Math.floor(diffMs / (24 * 60 * 60 * 1000));
    if (diffDays === 0) return '今日';
    if (diffDays === 1) return '昨日';
    if (diffDays <= 7) return '最近一周';
    if (diffDays <= 30) return '最近一月';
    if (diffDays <= 90) return '最近一季度';
    return '自定义时间';
  };


  // ---------- DateTime Picker helpers ----------
  const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
  const addMonths = (d: Date, delta: number) => new Date(d.getFullYear(), d.getMonth() + delta, 1);
  const getMonthLabel = (d: Date) => `${d.getFullYear()}年${String(d.getMonth() + 1).padStart(2, '0')}月`;
  const isSameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const buildMonthDays = (d: Date) => {
    const first = startOfMonth(d);
    const start = new Date(first);
    // Week starts on Sunday (0)
    start.setDate(first.getDate() - first.getDay());
    const days: Date[] = [];
    for (let i = 0; i < 42; i++) {
      const day = new Date(start);
      day.setDate(start.getDate() + i);
      days.push(day);
    }
    return days;
  };

  const setHMS = (target: 'from' | 'to', h?: number, m?: number, s?: number) => {
    if (target === 'from') {
      const d = new Date(tempFrom);
      if (h !== undefined) d.setHours(h);
      if (m !== undefined) d.setMinutes(m);
      if (s !== undefined) d.setSeconds(s);
      setTempFrom(d);
    } else {
      const d = new Date(tempTo);
      if (h !== undefined) d.setHours(h);
      if (m !== undefined) d.setMinutes(m);
      if (s !== undefined) d.setSeconds(s);
      setTempTo(d);
    }
  };

  const onDayClick = (day: Date) => {
    if (activeTarget === 'from') {
      const d = new Date(tempFrom);
      d.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
      setTempFrom(d);
    } else {
      const d = new Date(tempTo);
      d.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
      setTempTo(d);
    }
  };

  const applyPicker = () => {
    if (tempFrom >= tempTo) {
      alert('开始时间必须早于结束时间');
      return;
    }
    if (tempTo > new Date()) {
      alert('结束时间不能超过当前时间');
      return;
    }
    setFilters({ from: tempFrom, to: tempTo });
    onFilterChange?.(tempFrom, tempTo);
    setPickerOpen(false);
  };

  const cancelPicker = () => setPickerOpen(false);

  const hours = Array.from({ length: 24 }, (_, i) => i);
  const minutes = Array.from({ length: 60 }, (_, i) => i);
  const seconds = minutes;



  // Precompute month days for calendar rendering

  const weekRows = [0, 1, 2, 3, 4, 5];
  const weekdays = ['日','一','二','三','四','五','六'];

  return (
    <div className="time-filter">
      <div className="time-filter-header">
        <div className="time-filter-title">时间范围</div>
        <div className="current-filter">当前：{getCurrentFilterText()}</div>
      </div>

      <div className="time-filter-content">
        <div className="preset-filters">
          <button className="preset-btn" onClick={() => handlePresetFilter('today')}>
            今日
          </button>
          <button className="preset-btn" onClick={() => handlePresetFilter('yesterday')}>
            昨日
          </button>
          <button className="preset-btn" onClick={() => handlePresetFilter('last-week')}>
            最近一周
          </button>
          <button className="preset-btn" onClick={() => handlePresetFilter('last-month')}>
            最近一月
          </button>
          <button className="preset-btn" onClick={() => handlePresetFilter('last-quarter')}>
            最近一季度
          </button>
          <button className="preset-btn custom-btn" onClick={() => {
            // open modal instead of inline custom
            setTempFrom(new Date(filters.from));
            setTempTo(new Date(filters.to));
            setViewMonthFrom(new Date(filters.from.getFullYear(), filters.from.getMonth(), 1));
            setViewMonthTo(new Date(filters.to.getFullYear(), filters.to.getMonth(), 1));
            setActiveTarget('from');
            setPickerOpen(true);
            setCustomMode(false);
          }}>
            自定义
          </button>

      {pickerOpen && (
        <div className="modal-backdrop" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 1000 }}>
          <div className="modal" role="dialog" aria-modal="true" style={{ width: 'min(980px, 96%)', margin: '5vh auto', background: '#fff', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.2)' }}>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid #eee' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: '#666' }}>开始：</span>
                <strong>{tempFrom.toLocaleString('zh-CN')}</strong>
                <span style={{ margin: '0 8px', color: '#aaa' }}>→</span>
                <span style={{ fontSize: 12, color: '#666' }}>结束：</span>
                <strong>{tempTo.toLocaleString('zh-CN')}</strong>
              </div>
              <div style={{ display: 'flex', gap: 24 }}>
                <div className="month-nav" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <button className="text-button" onClick={() => setViewMonthFrom(addMonths(viewMonthFrom, -1))}>‹</button>
                  <strong>{getMonthLabel(viewMonthFrom)}</strong>
                  <button className="text-button" onClick={() => setViewMonthFrom(addMonths(viewMonthFrom, 1))}>›</button>
                </div>
                <div className="month-nav" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <button className="text-button" onClick={() => setViewMonthTo(addMonths(viewMonthTo, -1))}>‹</button>
                  <strong>{getMonthLabel(viewMonthTo)}</strong>
                  <button className="text-button" onClick={() => setViewMonthTo(addMonths(viewMonthTo, 1))}>›</button>
                </div>
              </div>
            </div>

            <div className="modal-body" style={{ padding: '12px 16px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 0.9fr', gap: 16 }}>
                {/* Left calendar (FROM) */}
                <div className="calendar-panel">
                  <table className="calendar-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>
                        {weekdays.map((w) => (
                          <th key={w} style={{ padding: '6px 0', color: '#666', fontWeight: 600 }}>{w}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {weekRows.map((week) => {
                        const days = buildMonthDays(viewMonthFrom);
                        return (
                          <tr key={week}>
                            {Array.from({ length: 7 }, (_, d) => {
                              const idx = week * 7 + d;
                              const day = days[idx];
                              const inMonth = day.getMonth() === viewMonthFrom.getMonth();
                              const selected = isSameDay(day, tempFrom);
                              return (
                                <td
                                  key={idx}
                                  onClick={() => {
                                    const d2 = new Date(tempFrom);
                                    d2.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
                                    setTempFrom(d2);
                                  }}
                                  style={{ padding: 6, textAlign: 'center', cursor: 'pointer', borderRadius: 4, background: selected ? '#e6f4ff' : 'transparent', color: inMonth ? '#222' : '#bbb' }}
                                >
                                  {day.getDate()}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Right calendar (TO) */}
                <div className="calendar-panel">
                  <table className="calendar-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>
                        {weekdays.map((w) => (
                          <th key={w} style={{ padding: '6px 0', color: '#666', fontWeight: 600 }}>{w}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {weekRows.map((week) => {
                        const days = buildMonthDays(viewMonthTo);
                        return (
                          <tr key={week}>
                            {Array.from({ length: 7 }, (_, d) => {
                              const idx = week * 7 + d;
                              const day = days[idx];
                              const inMonth = day.getMonth() === viewMonthTo.getMonth();
                              const selected = isSameDay(day, tempTo);
                              return (
                                <td
                                  key={idx}
                                  onClick={() => {
                                    const d2 = new Date(tempTo);
                                    d2.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
                                    setTempTo(d2);
                                  }}
                                  style={{ padding: 6, textAlign: 'center', cursor: 'pointer', borderRadius: 4, background: selected ? '#e6f4ff' : 'transparent', color: inMonth ? '#222' : '#bbb' }}
                                >
                                  {day.getDate()}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Time pickers */}
                <div className="time-panel" style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 12 }}>
                  <div>
                    <div style={{ marginBottom: 6, fontWeight: 600 }}>开始时间：{tempFrom.toLocaleString('zh-CN')}</div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <select value={tempFrom.getHours()} onChange={(e) => setHMS('from', parseInt(e.target.value), undefined, undefined)}>
                        {hours.map((h) => (
                          <option key={h} value={h}>{String(h).padStart(2, '0')}</option>
                        ))}
                      </select>
                      <select value={tempFrom.getMinutes()} onChange={(e) => setHMS('from', undefined, parseInt(e.target.value), undefined)}>
                        {minutes.map((m) => (
                          <option key={m} value={m}>{String(m).padStart(2, '0')}</option>
                        ))}
                      </select>
                      <select value={tempFrom.getSeconds()} onChange={(e) => setHMS('from', undefined, undefined, parseInt(e.target.value))}>
                        {seconds.map((s) => (
                          <option key={s} value={s}>{String(s).padStart(2, '0')}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <div style={{ marginBottom: 6, fontWeight: 600 }}>结束时间：{tempTo.toLocaleString('zh-CN')}</div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <select value={tempTo.getHours()} onChange={(e) => setHMS('to', parseInt(e.target.value), undefined, undefined)}>
                        {hours.map((h) => (
                          <option key={h} value={h}>{String(h).padStart(2, '0')}</option>
                        ))}
                      </select>
                      <select value={tempTo.getMinutes()} onChange={(e) => setHMS('to', undefined, parseInt(e.target.value), undefined)}>
                        {minutes.map((m) => (
                          <option key={m} value={m}>{String(m).padStart(2, '0')}</option>
                        ))}
                      </select>
                      <select value={tempTo.getSeconds()} onChange={(e) => setHMS('to', undefined, undefined, parseInt(e.target.value))}>
                        {seconds.map((s) => (
                          <option key={s} value={s}>{String(s).padStart(2, '0')}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, padding: '12px 16px', borderTop: '1px solid #eee' }}>
              <button className="cancel-btn" onClick={cancelPicker}>取消</button>
              <button className="apply-btn" onClick={applyPicker}>确定</button>
            </div>
          </div>
        </div>
      )}

        </div>

        {customMode && (
          <div className="custom-time-range">
            <div className="time-range-row">
              <div className="time-input-group">
                <label>开始时间</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="date-input"
                />
                <input
                  type="time"
                  value={fromTime}
                  onChange={(e) => setFromTime(e.target.value)}
                  className="time-input"
                />
              </div>
            </div>
            <div className="time-range-row">
              <div className="time-input-group">
                <label>结束时间</label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="date-input"
                />
                <input
                  type="time"
                  value={toTime}
                  onChange={(e) => setToTime(e.target.value)}
                  className="time-input"
                />
              </div>
            </div>
            <div className="custom-actions">
              <button className="apply-btn" onClick={handleCustomFilter}>
                应用
              </button>
              <button className="cancel-btn" onClick={() => setCustomMode(false)}>
                取消
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="current-range">
        <button
          className="range-info"
          onClick={() => {
            setTempFrom(new Date(filters.from));
            setTempTo(new Date(filters.to));
            setViewMonthFrom(new Date(filters.from.getFullYear(), filters.from.getMonth(), 1));
            setViewMonthTo(new Date(filters.to.getFullYear(), filters.to.getMonth(), 1));
            setPickerOpen(true);
          }}
          style={{ cursor: 'pointer' }}
          aria-label="选择时间范围"
        >
          <span className="range-label">时间段：</span>
          <span className="range-value">
            {filters.from.toLocaleString('zh-CN')} - {filters.to.toLocaleString('zh-CN')}
          </span>
        </button>
      </div>
    </div>
  );
};