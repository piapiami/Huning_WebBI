import { useState, useEffect, useRef } from 'react';
import { IslandEditor } from './IslandEditor';
import { settingsApi, productionApi } from '../services/api';

interface IslandConfigurationProps {
  islands: any[];
  onUpdate: (islands: any[]) => void;
  saving: boolean;
}

export const IslandConfiguration: React.FC<IslandConfigurationProps> = ({
  islands,
  onUpdate,
  saving
}) => {
  const [localIslands, setLocalIslands] = useState(islands);
  const [availableDevices, setAvailableDevices] = useState<any[]>([]);
  const [editingIsland, setEditingIsland] = useState<any | null>(null);
  const [showNewIslandForm, setShowNewIslandForm] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [loadingDevices, setLoadingDevices] = useState(false);

  // Production plans state (per island, per selected date)
  const [selectedDate, setSelectedDate] = useState<string>(() => new Date().toISOString().slice(0,10));
  const [plans, setPlans] = useState<Record<number, { id?: number; number?: number }>>({});
  const [loadingPlans, setLoadingPlans] = useState<boolean>(false);
  const [savingIslandId, setSavingIslandId] = useState<number | null>(null);
  const [savingAll, setSavingAll] = useState<boolean>(false);
  const [operatorName, setOperatorName] = useState<string>('');
  const [lastSavedIslandId, setLastSavedIslandId] = useState<number | null>(null);
  const [planSaveNotice, setPlanSaveNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const showPlanNotice = (type: 'success' | 'error', text: string) => {
    setPlanSaveNotice({ type, text });
    if (noticeTimerRef.current) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setPlanSaveNotice(null);
      noticeTimerRef.current = null;
    }, 3000);
  };

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setLocalIslands(islands);
    setHasChanges(false);
  }, [islands]);

  useEffect(() => {
    loadAvailableDevices();
  }, []);

  const loadAvailableDevices = async () => {
    try {
      setLoadingDevices(true);
      const devices = await settingsApi.getAvailableDevices();
      setAvailableDevices(devices);
    } catch (error) {
      console.error('Failed to load available devices:', error);
    } finally {
      setLoadingDevices(false);
    }
  };

  const handleIslandUpdate = (updatedIsland: any) => {
    const newIslands = localIslands.map(island =>
      island.id === updatedIsland.id ? updatedIsland : island
    );
    setLocalIslands(newIslands);
    setHasChanges(true);
    setEditingIsland(null);
  };

  const handleIslandCreate = (newIsland: any) => {
    const island = {
      ...newIsland,
      id: 0, // let backend assign identity id
      isActive: true
    };
    setLocalIslands([...localIslands, island]);
    setHasChanges(true);
    setShowNewIslandForm(false);
  };

  const handleIslandDelete = async (islandId: number) => {
    const island = localIslands.find(i => i.id === islandId);
    const islandName = island?.name || '该工序岛';

    if (!confirm(`确定要删除 ${islandName} 吗？\n\n删除后：\n✓ 工序岛配置将被移除\n✓ 该岛下的设备分配将被清除\n✓ 生产计划数据将被保留（可重新配置工序岛后恢复）\n\n此操作不可恢复！`)) return;

    try {
      if (islandId > 0) {
        await settingsApi.deleteIsland(islandId);
      }
      const newIslands = localIslands.filter(island => island.id !== islandId);
      setLocalIslands(newIslands);
      setHasChanges(true);
      alert(`${islandName} 已成功删除\n\n生产计划数据已保留，您可以重新创建同名工序岛来恢复配置。`);
    } catch (e: any) {
      console.error('删除工序岛失败', e);
      const errorData = e?.response?.data;
      const errorMsg = errorData?.error || e?.message || '未知错误';
      const details = errorData?.details || '';

      let alertMsg = `删除工序岛失败：${errorMsg}`;
      if (details) {
        alertMsg += `\n\n${details}`;
      } else {
        alertMsg += '\n\n请检查：\n1. 网络连接是否正常\n2. 是否有权限执行此操作\n3. 数据库连接是否正常';
      }

      alert(alertMsg);
    }
  };

  const handleSave = () => {
    onUpdate(localIslands);
  };

  // Load production plans for selected date
  useEffect(() => {
    const loadPlans = async () => {
      try {
        setLoadingPlans(true);
        const data = await productionApi.getByDate(selectedDate);
        const map: Record<number, { id?: number; number?: number }> = {};
        (data || []).forEach((p: any) => {
          if (!p) return;
          const key = p.islandID ?? p.islandId;
          if (key === null || key === undefined) return;
          map[key] = { id: p.id, number: p.number };
        });
        setPlans(map);
      } catch (e) {
        console.error('Failed to load production plans', e);
      } finally {
        setLoadingPlans(false);
      }
    };
    loadPlans();
    setLastSavedIslandId(null);
    setPlanSaveNotice(null);
  }, [selectedDate]);

  const handlePlanChange = (islandId: number, value: string) => {
    const num = value === '' ? undefined : Number(value);
    setPlans(prev => ({
      ...prev,
      [islandId]: { ...prev[islandId], number: num }
    }));
    if (lastSavedIslandId === islandId) {
      setLastSavedIslandId(null);
    }
  };

  const handlePlanSaveAll = async () => {
    // 只保存有明确数值的工序岛（跳过空输入）
    const itemsToSave = localIslands
      .filter(i => {
        const plan = plans[i.id];
        return plan !== undefined && plan.number !== undefined && !isNaN(plan.number as any);
      })
      .map(i => ({ islandID: i.id, number: plans[i.id]!.number!, time: selectedDate }));

    if (itemsToSave.length === 0) {
      alert('没有需要保存的数据，请先输入投产数量');
      return;
    }

    try {
      setSavingAll(true);
      const resp = await productionApi.bulkUpsert({ operator: operatorName || undefined, items: itemsToSave });
      const map: Record<number, { id?: number; number?: number }> = { ...plans };
      (resp || []).forEach((p: any) => {
        if (!p) return;
        const key = p.islandID ?? p.islandId;
        if (key === null || key === undefined) return;
        map[key] = { id: p.id, number: p.number };
      });
      setPlans(map);
      setLastSavedIslandId(null);
      showPlanNotice('success', `批量保存成功：已保存 ${(resp || []).length} 个工序岛的投产计划`);
    } catch (e) {
      console.error('Bulk save failed', e);
      showPlanNotice('error', '批量保存失败，请稍后重试');
      alert('批量保存失败，请重试');
    } finally {
      setSavingAll(false);
    }
  };

  const handlePlanSave = async (islandId: number) => {
    try {
      setSavingIslandId(islandId);
      const number = plans[islandId]?.number ?? 0;
      const payload = { islandID: islandId, number, time: selectedDate };
      const saved = await productionApi.upsert({ ...payload, operator: operatorName || undefined });
      if (!saved) {
        throw new Error('保存成功但未返回记录');
      }
      setPlans(prev => ({ ...prev, [islandId]: { id: saved.id, number: saved.number } }));
      setLastSavedIslandId(islandId);
      const islandName = localIslands.find(i => i.id === islandId)?.name || `工序岛 ${islandId}`;
      showPlanNotice('success', `${islandName} 预计投产数量保存成功`);
    } catch (e) {
      console.error('Save production plan failed', e);
      showPlanNotice('error', '单个保存失败，请稍后重试');
      alert('保存失败，请稍后重试');
    } finally {
      setSavingIslandId(null);
    }
  };

  const handleReset = () => {
    setLocalIslands(islands);
    setHasChanges(false);
    setEditingIsland(null);
    setShowNewIslandForm(false);
  };

  const getIslandDeviceCount = (island: any) =>
    island.devices?.filter((d: any) => d.isActive)?.length || 0;

  const getUnassignedDevicesCount = () => {
    const assignedDeviceIds = new Set<number>();
    localIslands.forEach(island => {
      island.devices?.forEach((device: any) => {
        if (device.isActive) {
          assignedDeviceIds.add(device.deviceId);
        }
      });
    });
    return availableDevices.filter(device => !assignedDeviceIds.has(device.deviceId)).length;
  };

  return (
    <div className="island-configuration">
      <div className="settings-section">
        <div className="section-header">
          <h2 className="section-title">工序岛配置</h2>
          <div className="section-description">
            调整每个工序岛包含的设备，确保看板展示与现场一致。
          </div>
        </div>

        <div className="island-stats">
          <div className="stat-item">
            <span className="stat-label">工序岛数量</span>
            <span className="stat-value">{localIslands.length}</span>
          </div>
          <div className="stat-item">
            <span className="stat-label">已导入设备</span>
            <span className="stat-value">{availableDevices.length}</span>
          </div>
          <div className="stat-item">
            <span className="stat-label">未分配设备</span>
            <span className="stat-value unassigned">{getUnassignedDevicesCount()}</span>
          </div>
        </div>

        <div className="island-list">
          {localIslands.map((island, index) => (
            <div key={island.id} className="island-card">
              <div className="island-header">
                <div className="island-info">
                  <h3 className="island-name">{island.name}</h3>
                  <div className="island-description">{island.description || '暂无描述'}</div>
                  <div className="island-meta">
                    <span className="device-count">{getIslandDeviceCount(island)} 台设备</span>
                    <span className="sort-order">排序 {island.sortOrder || index + 1}</span>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 12 }}>
                      <input
                        type="checkbox"
                        checked={island.showWorkOrderCount ?? true}
                        onChange={(e) => {
                          const updated = localIslands.map(i => i.id === island.id ? { ...i, showWorkOrderCount: e.target.checked } : i);
                          setLocalIslands(updated);
                          setHasChanges(true);
                        }}
                      />
                      <span>显示工单数</span>
                    </label>
                  </div>
                </div>
                <div className="island-actions" style={{ display: 'flex', gap: 8 }}>
                  <button
                    className="btn btn-sm"
                    title="上移"
                    onClick={() => {
                      if (index === 0) return;
                      const arr = [...localIslands];
                      [arr[index - 1], arr[index]] = [arr[index], arr[index - 1]];
                      // 重新赋值 sortOrder
                      const updated = arr.map((i, idx) => ({ ...i, sortOrder: idx + 1 }));
                      setLocalIslands(updated);
                      setHasChanges(true);
                    }}
                    disabled={saving || index === 0}
                  >上移</button>
                  <button
                    className="btn btn-sm"
                    title="下移"
                    onClick={() => {
                      if (index === localIslands.length - 1) return;
                      const arr = [...localIslands];
                      [arr[index], arr[index + 1]] = [arr[index + 1], arr[index]];
                      const updated = arr.map((i, idx) => ({ ...i, sortOrder: idx + 1 }));
                      setLocalIslands(updated);
                      setHasChanges(true);
                    }}
                    disabled={saving || index === localIslands.length - 1}
                  >下移</button>
                  <button
                    className="btn btn-sm btn-secondary"
                    onClick={() => setEditingIsland(island)}
                    disabled={saving}
                  >
                    编辑
                  </button>
                  <button
                    className="btn btn-sm btn-warning"
                    title="将该工序岛下所有设备移除（可用于清理重复项）"
                    onClick={async () => {
                      if (!confirm(`确定要清空工序岛 “${island.name}” 下的所有设备吗？`)) return;
                      try {
                        await settingsApi.bulkDeleteIslandDevices(island.id);
                        // 前端同步：清空该岛的设备
                        const updated = localIslands.map(i => i.id === island.id ? { ...i, devices: [] } : i);
                        setLocalIslands(updated);
                        setHasChanges(true);
                      } catch (e) {
                        console.error('批量清空设备失败', e);
                        alert('批量清空设备失败，请稍后重试');
                      }
                    }}
                    disabled={saving || !getIslandDeviceCount(island)}
                  >
                    全选删除
                  </button>
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={() => handleIslandDelete(island.id)}
                    disabled={saving}
                  >
                    移除
                  </button>
                </div>
              </div>

              <div className="island-devices">
                {island.devices?.filter((d: any) => d.isActive)?.length ? (
                  <div className="devices-grid">
                    {island.devices
                      .filter((d: any) => d.isActive)
                      .map((device: any) => (
                        <div key={device.deviceId} className="device-tag">
                          <span className="device-name">{device.deviceName}</span>
                        </div>
                      ))}
                  </div>
                ) : (
                  <div className="empty-island">暂无设备</div>
                )}
              </div>
            </div>
          ))}

          <div className="add-island-card">
      <div className="settings-section" style={{ marginTop: 24 }}>
        <div className="section-header">
          <h2 className="section-title">预计投产配置</h2>
          <div className="section-description">
            为每个工序岛设置当天的预计投产数量。日期默认今天，支持按日维护；超出日期将自动不显示。
          </div>
        </div>

        <div className="form-grid" style={{ alignItems: 'center', margin: '8px 0 12px 0' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>日期</span>
            <input type="date" value={selectedDate} onChange={e => setSelectedDate(e.target.value)} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>操作人</span>
            <input type="text" value={operatorName} onChange={e => setOperatorName(e.target.value)} placeholder="可选" />
          </label>
          <div style={{ marginLeft: 'auto' }}>
            <button className="btn btn-sm btn-primary" onClick={handlePlanSaveAll} disabled={savingAll}>
              {savingAll ? '批量保存中...' : '保存全部'}
            </button>
          </div>
          {loadingPlans && <div style={{ color: 'var(--muted)' }}>加载中...</div>}
        </div>
        {planSaveNotice && (
          <div
            style={{
              margin: '0 0 12px 0',
              padding: '8px 12px',
              borderRadius: 6,
              border: `1px solid ${planSaveNotice.type === 'success' ? '#86efac' : '#fca5a5'}`,
              background: planSaveNotice.type === 'success' ? '#f0fdf4' : '#fef2f2',
              color: planSaveNotice.type === 'success' ? '#166534' : '#991b1b',
              fontSize: 13,
              fontWeight: 500,
            }}
          >
            {planSaveNotice.text}
          </div>
        )}

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid var(--border)' }}>
            <colgroup>
              <col style={{ width: '40%' }} />
              <col style={{ width: '30%' }} />
              <col style={{ width: '30%' }} />
            </colgroup>
            <thead>
              <tr style={{ background: 'var(--bg-secondary)' }}>
                <th style={{ textAlign: 'left', padding: '8px 12px', border: '1px solid var(--border)' }}>工序岛</th>
                <th style={{ textAlign: 'left', padding: '8px 12px', border: '1px solid var(--border)' }}>预计投产数量</th>
                <th style={{ textAlign: 'right', padding: '8px 12px', border: '1px solid var(--border)' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {localIslands.map((island) => (
                <tr key={`plan-${island.id}`}>
                  <td style={{ padding: '8px 12px', border: '1px solid var(--border)' }}>{island.name}</td>
                  <td style={{ padding: '8px 12px', border: '1px solid var(--border)' }}>
                    <input
                      type="number"
                      step="0.01"
                      style={{ width: 160 }}
                      value={plans[island.id]?.number ?? ''}
                      onChange={(e) => handlePlanChange(island.id, e.target.value)}
                      placeholder="输入数量"
                    />
                  </td>
                  <td style={{ padding: '8px 12px', border: '1px solid var(--border)', textAlign: 'right' }}>
                    {lastSavedIslandId === island.id && savingIslandId !== island.id && (
                      <span style={{ marginRight: 10, color: '#16a34a', fontSize: 12, fontWeight: 600 }}>
                        已保存
                      </span>
                    )}
                    <button
                      className="btn btn-sm btn-primary"
                      onClick={() => handlePlanSave(island.id)}
                      disabled={savingIslandId === island.id}
                    >
                      {savingIslandId === island.id ? '保存中...' : '保存'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

            <button
              className="add-island-btn"
              onClick={() => setShowNewIslandForm(true)}
              disabled={saving}
            >
              新建工序岛
            </button>
          </div>
        </div>

        <div className="form-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleReset}
            disabled={!hasChanges || saving}
          >
            重置
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSave}
            disabled={!hasChanges || saving}
          >
            {saving ? '保存中...' : '保存'}
          </button>
        </div>
      </div>

      {(editingIsland || showNewIslandForm) && (
        <IslandEditor
          island={editingIsland}
          availableDevices={availableDevices}
          assignedDevices={localIslands.flatMap(i => i.devices || [])}
          onSave={editingIsland ? handleIslandUpdate : handleIslandCreate}
          onCancel={() => {
            setEditingIsland(null);
            setShowNewIslandForm(false);
          }}
          loading={loadingDevices}
        />
      )}

      <div className="settings-help">
        <div className="help-header">配置说明</div>
        <div className="help-content">
          <ul>
            <li>每台设备只能归属一个工序岛，便于统计。</li>
            <li>排序字段决定在看板中的展示顺序，可依据现场布局调整。</li>
            <li>移除工序岛之前，请确认设备是否需要重新分配。</li>
          </ul>
        </div>
      </div>
    </div>
  );
};
