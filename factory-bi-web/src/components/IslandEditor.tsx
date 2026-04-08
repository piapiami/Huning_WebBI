import { useState, useEffect, useMemo } from 'react';

interface IslandEditorProps {
  island?: any;
  availableDevices: any[];
  assignedDevices: any[];
  onSave: (island: any) => void;
  onCancel: () => void;
  loading: boolean;
}

export const IslandEditor: React.FC<IslandEditorProps> = ({
  island,
  availableDevices,
  assignedDevices,
  onSave,
  onCancel,
  loading
}) => {
  // 设备名称兜底映射：避免历史配置里缺少 deviceName 导致弹窗中只显示 #序号
  const idToName = useMemo(() => {
    const m = new Map<number, string>();
    (availableDevices || []).forEach((d: any) => m.set(d.deviceId, d.deviceName));
    (assignedDevices || []).forEach((d: any) => { if (d?.deviceName) m.set(d.deviceId, d.deviceName); });
    return m;
  }, [availableDevices, assignedDevices]);

  const normalizeDevices = (list: any[] | undefined) =>
    (list || [])
      .filter((d: any) => d && d.isActive !== false)
      .map((d: any, idx: number) => ({
        deviceId: d.deviceId,
        deviceName: d.deviceName || idToName.get(d.deviceId) || String(d.deviceId),
        sortOrder: d.sortOrder ?? idx + 1,
        isActive: d.isActive !== false,
      }));

  const [formData, setFormData] = useState({
    name: island?.name || '',
    description: island?.description || '',
    devices: normalizeDevices(island?.devices)
  });
  const [searchTerm, setSearchTerm] = useState('');

  // 只在 island 的 id 变化时重新初始化表单数据
  // 移除 idToName 依赖，避免设备列表更新时重置用户的勾选操作
  useEffect(() => {
    if (island) {
      setFormData({
        name: island.name || '',
        description: island.description || '',
        devices: normalizeDevices(island.devices)
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [island?.id]);

  const getAvailableDevicesForSelection = () => {
    const currentIslandDeviceIds = new Set(formData.devices.map((d: any) => d.deviceId));
    const otherAssignedDeviceIds = new Set(
      assignedDevices
        .filter((d: any) => d.isActive && !currentIslandDeviceIds.has(d.deviceId))
        .map((d: any) => d.deviceId)
    );

    return availableDevices.filter(device => {
      const matchesSearch = (device.deviceName || '').toLowerCase().includes(searchTerm.toLowerCase());
      const isNotAssignedElsewhere = !otherAssignedDeviceIds.has(device.deviceId);
      return matchesSearch && isNotAssignedElsewhere;
    });
  };

  const handleDeviceToggle = (device: any) => {
    const alreadySelected = formData.devices.some((d: any) => d.deviceId === device.deviceId);

    if (alreadySelected) {
      setFormData(prev => ({
        ...prev,
        devices: prev.devices.filter((d: any) => d.deviceId !== device.deviceId)
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        devices: [
          ...prev.devices,
          {
            deviceId: device.deviceId,
            deviceName: device.deviceName,
            sortOrder: prev.devices.length + 1,
            isActive: true
          }
        ]
      }));
    }
  };

  const handleDeviceReorder = (deviceId: number, direction: 'up' | 'down') => {
    const devices = [...formData.devices];
    const currentIndex = devices.findIndex(d => d.deviceId === deviceId);
    if (currentIndex === -1) return;

    const newIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (newIndex < 0 || newIndex >= devices.length) return;

    [devices[currentIndex], devices[newIndex]] = [devices[newIndex], devices[currentIndex]];
    devices.forEach((device, index) => {
      device.sortOrder = index + 1;
    });
    setFormData(prev => ({ ...prev, devices }));
  };

  const handleSave = () => {
    if (!formData.name.trim()) {
      alert('请填写工序岛名称');
      return;
    }

    const islandData = {
      ...island,
      name: formData.name.trim(),
      description: formData.description.trim(),
      devices: formData.devices,
      sortOrder: island?.sortOrder || 1
    };

    onSave(islandData);
  };

  const availableForSelection = getAvailableDevicesForSelection();

  return (
    <div className="island-editor-overlay">
      <div className="island-editor">
        <div className="editor-header">
          <h3 className="editor-title">{island ? '编辑工序岛' : '新建工序岛'}</h3>
        </div>

        <div className="editor-content">
          <div className="editor-section">
            <h4 className="section-title">基础信息</h4>
            <div className="form-grid">
              <div className="form-group">
                <label>名称</label>
                <input
                  className="form-input"
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="请输入工序岛名称"
                />
              </div>
              <div className="form-group">
                <label>说明</label>
                <input
                  className="form-input"
                  type="text"
                  value={formData.description}
                  onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="可选，可用于备注操作要点"
                />
              </div>
            </div>
          </div>

          <div className="editor-section">
            <h4 className="section-title">设备分配</h4>
            <div className="section-subtitle">已选择 {formData.devices.length} 台设备</div>

            {formData.devices.length > 0 && (
              <div className="selected-devices">
                <h5 className="subsection-title">已分配设备</h5>
                <div className="device-list">
                  {formData.devices.map((device: any, index: number) => (
                    <div key={device.deviceId} className="device-item selected">
                      <div className="device-info">
                        <span className="device-name">{device.deviceName}</span>
                        <span className="device-order">#{device.sortOrder}</span>
                      </div>
                      <div className="device-actions">
                        <button
                          className="btn-icon"
                          onClick={() => handleDeviceReorder(device.deviceId, 'up')}
                          disabled={index === 0}
                          title="上移"
                        >
                          上移
                        </button>
                        <button
                          className="btn-icon"
                          onClick={() => handleDeviceReorder(device.deviceId, 'down')}
                          disabled={index === formData.devices.length - 1}
                          title="下移"
                        >
                          下移
                        </button>
                        <button
                          className="btn-icon remove"
                          onClick={() => handleDeviceToggle(device)}
                          title="移除"
                        >
                          移除
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="available-devices">
              <h5 className="subsection-title">可分配设备</h5>
              <div className="device-search">
                <input
                  type="text"
                  className="search-input"
                  placeholder="输入名称过滤设备"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>

              {loading ? (
                <div className="loading-devices">
                  <div className="loading-spinner"></div>
                  <span>正在加载设备...</span>
                </div>
              ) : (
                <div className="device-list">
                  {(
                    // 保障唯一：按 deviceId 去重，避免后端偶发重复行导致视觉异常
                    Array.from(new Map(availableForSelection.map(d => [d.deviceId, d])).values())
                  ).length > 0 ? (
                    Array.from(new Map(availableForSelection.map(d => [d.deviceId, d])).values()).map((device: any) => {
                      const isSelected = formData.devices.some((d: any) => d.deviceId === device.deviceId);
                      return (
                        <div
                          key={device.deviceId}
                          className={`device-item available ${isSelected ? 'selected' : ''}`}
                          onClick={() => handleDeviceToggle(device)}
                        >
                          <div className="device-info">
                            <span className="device-name">{device.deviceName}</span>
                            <span className="device-status">
                              {device.status === 'running' ? '运行中' :
                               device.status === 'waiting' ? '待机' :
                               device.status === 'alarm' ? '告警' : '待机'}
                            </span>
                          </div>
                          <div className="device-checkbox" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => { e.stopPropagation(); handleDeviceToggle(device); }}
                            />
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="no-devices">
                      {searchTerm ? '没有匹配的设备' : '暂无可分配设备'}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="editor-footer">
          <button className="btn btn-secondary" onClick={onCancel}>
            取消
          </button>
          <button className="btn btn-primary" onClick={handleSave}>
            {island ? '保存' : '确定新增'}
          </button>
        </div>
      </div>
    </div>
  );
};
