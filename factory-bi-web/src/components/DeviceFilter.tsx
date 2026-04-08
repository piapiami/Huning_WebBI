import { useState, useEffect, useRef } from 'react';
import { useStore } from '../store/useStore';
import { useAllDevices } from '../hooks/useDevices';
import { resolveIslandName } from '../utils/island';

export interface DeviceFilterProps {
  onFilterChange?: (deviceIds: number[]) => void;
}

export const DeviceFilter: React.FC<DeviceFilterProps> = ({ onFilterChange }) => {
  const { filters, setFilters } = useStore();
  const { data: allDevices, isLoading } = useAllDevices();
  const [isOpen, setIsOpen] = useState(false);
  const [selectedDevices, setSelectedDevices] = useState<number[]>(filters.deviceIds || []);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  useEffect(() => {
    setSelectedDevices(filters.deviceIds || []);
  }, [filters.deviceIds]);

  const handleDeviceToggle = (deviceId: number) => {
    const newSelectedDevices = selectedDevices.includes(deviceId)
      ? selectedDevices.filter(id => id !== deviceId)
      : [...selectedDevices, deviceId];

    setSelectedDevices(newSelectedDevices);
    setFilters({ deviceIds: newSelectedDevices });
    onFilterChange?.(newSelectedDevices);
  };

  const handleSelectAll = () => {
    if (!allDevices) {
      return;
    }

    const allDeviceIds = allDevices.map(device => device.deviceId);
    setSelectedDevices(allDeviceIds);
    setFilters({ deviceIds: allDeviceIds });
    onFilterChange?.(allDeviceIds);
  };

  const handleClearAll = () => {
    setSelectedDevices([]);
    setFilters({ deviceIds: [] });
    onFilterChange?.([]);
  };

  const getSelectedDeviceNames = () => {
    if (!allDevices || selectedDevices.length === 0) {
      return '全部设备';
    }

    if (selectedDevices.length === allDevices.length) {
      return '全部设备';
    }

    if (selectedDevices.length === 1) {
      const device = allDevices.find(d => d.deviceId === selectedDevices[0]);
      return device?.deviceName || '未知设备';
    }

    return `已选择 ${selectedDevices.length} 台设备`;
  };

  type DeviceItem = NonNullable<typeof allDevices>[number];

  const devicesByIsland = () => {
    if (!allDevices) {
      return {} as Record<string, DeviceItem[]>;
    }

    return allDevices.reduce<Record<string, DeviceItem[]>>((groups, device) => {
      const islandName = resolveIslandName(device.deviceName);
      if (!groups[islandName]) {
        groups[islandName] = [];
      }
      groups[islandName].push(device);
      return groups;
    }, {});
  };

  if (isLoading) {
    return (
      <div className="device-filter loading">
        <div className="device-filter-header">
          <span className="device-filter-title">设备筛选</span>
        </div>
        <div className="device-filter-content">
          <div className="loading-text">正在加载设备列表...</div>
        </div>
      </div>
    );
  }

  const grouped = devicesByIsland();

  return (
    <div className="device-filter" ref={dropdownRef}>
      <div className="device-filter-header">
        <div className="device-filter-title">设备筛选</div>
        <div className="selected-count">
          {selectedDevices.length > 0 ? `${selectedDevices.length}/${allDevices?.length || 0}` : '全部'}
        </div>
      </div>

      <div className="device-filter-content">
        <div
          className={`device-selector ${isOpen ? 'open' : ''}`}
          onClick={() => setIsOpen(!isOpen)}
        >
          <div className="selector-display">
            <span className="selected-text">{getSelectedDeviceNames()}</span>
            <span className="dropdown-label">{isOpen ? '收起' : '展开'}</span>
          </div>
        </div>

        {isOpen && (
          <div className="device-dropdown">
            <div className="dropdown-header">
              <div className="bulk-actions">
                <button
                  className="bulk-btn select-all"
                  onClick={handleSelectAll}
                  disabled={selectedDevices.length === allDevices?.length}
                >
                  全选
                </button>
                <button
                  className="bulk-btn clear-all"
                  onClick={handleClearAll}
                  disabled={selectedDevices.length === 0}
                >
                  清空
                </button>
              </div>
              <div className="search-info">
                共 {allDevices?.length || 0} 台设备
              </div>
            </div>

            <div className="device-list">
              {Object.entries(grouped).map(([islandName, devices]) => (
                <div key={islandName} className="island-group">
                  <div className="island-header">
                    <span className="island-name">{islandName}</span>
                    <span className="island-count">（{devices.length} 台）</span>
                  </div>
                  <div className="island-devices">
                    {devices.map((device) => (
                      (() => {
                        const normalizedStatus = (device.status === 'running' || device.status === 'waiting' || device.status === 'alarm')
                          ? device.status
                          : 'waiting';
                        return (
                      <div
                        key={device.deviceId}
                        className={`device-item ${selectedDevices.includes(device.deviceId) ? 'selected' : ''}`}
                        onClick={() => handleDeviceToggle(device.deviceId)}
                      >
                        <div className="device-checkbox">
                          <input
                            type="checkbox"
                            checked={selectedDevices.includes(device.deviceId)}
                            onChange={() => handleDeviceToggle(device.deviceId)}
                            onClick={(e) => e.stopPropagation()}
                          />
                        </div>
                        <div className="device-info">
                          <div className="device-name">{device.deviceName}</div>
                          <div className="device-status">
                            <span className={`status-dot status-${normalizedStatus}`}></span>
                            <span className="status-text">
                              {normalizedStatus === 'running' ? '运行中' :
                               normalizedStatus === 'waiting' ? '待命' :
                               normalizedStatus === 'alarm' ? '告警' : '待机'}
                            </span>
                          </div>
                        </div>
                      </div>
                        );
                      })()
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {selectedDevices.length > 0 && (
        <div className="selected-devices-summary">
          <div className="summary-header">已选设备：</div>
          <div className="selected-devices-list">
            {selectedDevices.slice(0, 3).map(deviceId => {
              const device = allDevices?.find(d => d.deviceId === deviceId);
              return device ? (
                <span key={deviceId} className="selected-device-tag">
                  {device.deviceName}
                </span>
              ) : null;
            })}
            {selectedDevices.length > 3 && (
              <span className="more-devices">
                +{selectedDevices.length - 3} …
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
