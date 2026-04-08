import React, { useState, useMemo } from 'react';

interface DateTimePickerProps {
  from: Date;
  to: Date;
  onApply: (from: Date, to: Date) => void;
  onCancel: () => void;
}

export const DateTimePicker: React.FC<DateTimePickerProps> = ({ from, to, onApply, onCancel }) => {
  const [tempFrom, setTempFrom] = useState<Date>(new Date(from));
  const [tempTo, setTempTo] = useState<Date>(new Date(to));
  const [viewMonthFrom, setViewMonthFrom] = useState<Date>(new Date(from.getFullYear(), from.getMonth(), 1));
  const [viewMonthTo, setViewMonthTo] = useState<Date>(new Date(to.getFullYear(), to.getMonth(), 1));

  const addMonths = (date: Date, months: number): Date => {
    const d = new Date(date);
    d.setMonth(d.getMonth() + months);
    return d;
  };

  const setHMS = (target: 'from' | 'to', h?: number, m?: number, s?: number) => {
    const d = new Date(target === 'from' ? tempFrom : tempTo);
    if (h !== undefined) d.setHours(h);
    if (m !== undefined) d.setMinutes(m);
    if (s !== undefined) d.setSeconds(s);
    target === 'from' ? setTempFrom(d) : setTempTo(d);
  };

  const handleApply = () => {
    if (tempFrom >= tempTo) {
      alert('开始时间必须早于结束时间');
      return;
    }
    if (tempTo > new Date()) {
      alert('结束时间不能超过当前时间');
      return;
    }
    onApply(tempFrom, tempTo);
  };

  const hours = Array.from({ length: 24 }, (_, i) => i);
  const minutes = Array.from({ length: 60 }, (_, i) => i);
  const seconds = minutes;

  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];

  const buildCalendar = (viewMonth: Date) => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const weeks: Array<Array<number | null>> = [];
    let week: Array<number | null> = new Array(firstDay).fill(null);
    
    for (let day = 1; day <= daysInMonth; day++) {
      week.push(day);
      if (week.length === 7) {
        weeks.push(week);
        week = [];
      }
    }
    if (week.length > 0) {
      while (week.length < 7) week.push(null);
      weeks.push(week);
    }
    return weeks;
  };

  const calendarFrom = useMemo(() => buildCalendar(viewMonthFrom), [viewMonthFrom]);
  const calendarTo = useMemo(() => buildCalendar(viewMonthTo), [viewMonthTo]);

  const selectDay = (target: 'from' | 'to', day: number, viewMonth: Date) => {
    const d = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), day);
    const current = target === 'from' ? tempFrom : tempTo;
    d.setHours(current.getHours(), current.getMinutes(), current.getSeconds());
    target === 'from' ? setTempFrom(d) : setTempTo(d);
  };

  const isSameDay = (d1: Date, d2: Date) => 
    d1.getFullYear() === d2.getFullYear() && 
    d1.getMonth() === d2.getMonth() && 
    d1.getDate() === d2.getDate();

  return (
    <div className="modal-backdrop" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 1200 }} onClick={onCancel}>
      <div className="modal" role="dialog" aria-modal="true" style={{ width: 'min(900px, 96%)', margin: '5vh auto', background: '#fff', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.2)' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid #eee' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: '#666' }}>开始：</span>
            <strong>{tempFrom.toLocaleString('zh-CN')}</strong>
            <span style={{ margin: '0 8px', color: '#aaa' }}>→</span>
            <span style={{ fontSize: 12, color: '#666' }}>结束：</span>
            <strong>{tempTo.toLocaleString('zh-CN')}</strong>
          </div>
        </div>

        <div className="modal-body" style={{ padding: '16px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
            {/* Left panel (FROM) */}
            <div className="calendar-panel">
              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 13, color: '#666', marginBottom: 8, fontWeight: 600 }}>开始时间</div>
                {/* Month navigation */}
                <div style={{ display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
                  <button className="text-button" onClick={() => setViewMonthFrom(addMonths(viewMonthFrom, -1))}>‹</button>
                  <span style={{ fontSize: 14, fontWeight: 600, minWidth: 100, textAlign: 'center' }}>
                    {viewMonthFrom.getFullYear()}年{viewMonthFrom.getMonth() + 1}月
                  </span>
                  <button className="text-button" onClick={() => setViewMonthFrom(addMonths(viewMonthFrom, 1))}>›</button>
                </div>
              </div>

              {/* Calendar */}
              <table className="calendar-table" style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 16 }}>
                <thead>
                  <tr>
                    {weekdays.map((w) => (
                      <th key={w} style={{ padding: '6px 0', color: '#666', fontWeight: 600, fontSize: 12 }}>{w}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {calendarFrom.map((week, i) => (
                    <tr key={i}>
                      {week.map((day, j) => {
                        if (day === null) return <td key={j} />;
                        const d = new Date(viewMonthFrom.getFullYear(), viewMonthFrom.getMonth(), day);
                        const isSelected = isSameDay(d, tempFrom);
                        return (
                          <td key={j} style={{ padding: 2 }}>
                            <button
                              onClick={() => selectDay('from', day, viewMonthFrom)}
                              style={{
                                width: '100%',
                                padding: '8px 0',
                                border: 'none',
                                borderRadius: 4,
                                background: isSelected ? 'var(--primary)' : 'transparent',
                                color: isSelected ? '#fff' : '#333',
                                cursor: 'pointer',
                                fontSize: 13,
                                fontWeight: isSelected ? 600 : 400
                              }}
                            >
                              {day}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Time selector */}
              <div style={{ borderTop: '1px solid #eee', paddingTop: 12 }}>
                <div style={{ fontSize: 12, color: '#666', marginBottom: 8, fontWeight: 600 }}>时间</div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <select value={tempFrom.getHours()} onChange={(e) => setHMS('from', parseInt(e.target.value), undefined, undefined)} style={{ flex: 1, padding: '6px 8px', borderRadius: 4, border: '1px solid var(--border)', fontSize: 13 }}>
                    {hours.map((h) => (
                      <option key={h} value={h}>{String(h).padStart(2, '0')}</option>
                    ))}
                  </select>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>:</span>
                  <select value={tempFrom.getMinutes()} onChange={(e) => setHMS('from', undefined, parseInt(e.target.value), undefined)} style={{ flex: 1, padding: '6px 8px', borderRadius: 4, border: '1px solid var(--border)', fontSize: 13 }}>
                    {minutes.map((m) => (
                      <option key={m} value={m}>{String(m).padStart(2, '0')}</option>
                    ))}
                  </select>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>:</span>
                  <select value={tempFrom.getSeconds()} onChange={(e) => setHMS('from', undefined, undefined, parseInt(e.target.value))} style={{ flex: 1, padding: '6px 8px', borderRadius: 4, border: '1px solid var(--border)', fontSize: 13 }}>
                    {seconds.map((s) => (
                      <option key={s} value={s}>{String(s).padStart(2, '0')}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Right panel (TO) */}
            <div className="calendar-panel">
              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 13, color: '#666', marginBottom: 8, fontWeight: 600 }}>结束时间</div>
                {/* Month navigation */}
                <div style={{ display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
                  <button className="text-button" onClick={() => setViewMonthTo(addMonths(viewMonthTo, -1))}>‹</button>
                  <span style={{ fontSize: 14, fontWeight: 600, minWidth: 100, textAlign: 'center' }}>
                    {viewMonthTo.getFullYear()}年{viewMonthTo.getMonth() + 1}月
                  </span>
                  <button className="text-button" onClick={() => setViewMonthTo(addMonths(viewMonthTo, 1))}>›</button>
                </div>
              </div>

              {/* Calendar */}
              <table className="calendar-table" style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 16 }}>
                <thead>
                  <tr>
                    {weekdays.map((w) => (
                      <th key={w} style={{ padding: '6px 0', color: '#666', fontWeight: 600, fontSize: 12 }}>{w}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {calendarTo.map((week, i) => (
                    <tr key={i}>
                      {week.map((day, j) => {
                        if (day === null) return <td key={j} />;
                        const d = new Date(viewMonthTo.getFullYear(), viewMonthTo.getMonth(), day);
                        const isSelected = isSameDay(d, tempTo);
                        return (
                          <td key={j} style={{ padding: 2 }}>
                            <button
                              onClick={() => selectDay('to', day, viewMonthTo)}
                              style={{
                                width: '100%',
                                padding: '8px 0',
                                border: 'none',
                                borderRadius: 4,
                                background: isSelected ? 'var(--primary)' : 'transparent',
                                color: isSelected ? '#fff' : '#333',
                                cursor: 'pointer',
                                fontSize: 13,
                                fontWeight: isSelected ? 600 : 400
                              }}
                            >
                              {day}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Time selector */}
              <div style={{ borderTop: '1px solid #eee', paddingTop: 12 }}>
                <div style={{ fontSize: 12, color: '#666', marginBottom: 8, fontWeight: 600 }}>时间</div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <select value={tempTo.getHours()} onChange={(e) => setHMS('to', parseInt(e.target.value), undefined, undefined)} style={{ flex: 1, padding: '6px 8px', borderRadius: 4, border: '1px solid var(--border)', fontSize: 13 }}>
                    {hours.map((h) => (
                      <option key={h} value={h}>{String(h).padStart(2, '0')}</option>
                    ))}
                  </select>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>:</span>
                  <select value={tempTo.getMinutes()} onChange={(e) => setHMS('to', undefined, parseInt(e.target.value), undefined)} style={{ flex: 1, padding: '6px 8px', borderRadius: 4, border: '1px solid var(--border)', fontSize: 13 }}>
                    {minutes.map((m) => (
                      <option key={m} value={m}>{String(m).padStart(2, '0')}</option>
                    ))}
                  </select>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>:</span>
                  <select value={tempTo.getSeconds()} onChange={(e) => setHMS('to', undefined, undefined, parseInt(e.target.value))} style={{ flex: 1, padding: '6px 8px', borderRadius: 4, border: '1px solid var(--border)', fontSize: 13 }}>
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
          <button className="cancel-btn" onClick={onCancel}>取消</button>
          <button className="apply-btn" onClick={handleApply}>确定</button>
        </div>
      </div>
    </div>
  );
};

