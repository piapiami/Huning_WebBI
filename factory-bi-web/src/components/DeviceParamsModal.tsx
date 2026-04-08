import React, { useState } from 'react';
import { Device } from '../types';
import { ParameterTrendModal } from './ParameterTrendModal';

interface DeviceParamsModalProps {
  device: Device;
  onClose: () => void;
}

// 仅参数列表的轻量弹窗
export const DeviceParamsModal: React.FC<DeviceParamsModalProps> = ({ device, onClose }) => {
  const [selectedParam, setSelectedParam] = useState<string | null>(null);

  return (
    <>
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '1100px', width: '80vw' }}>
          <div style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h3 style={{ margin: 0, fontSize: 16, color: 'var(--primary)' }}>{device.deviceName} - 参数列表</h3>
              <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer' }}>×</button>
            </div>

            <div style={{ maxHeight: 480, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 6 }}>
              {device.parameters.map((param, index) => {
                const rate = Math.round(param.passRate);
                const color = rate >= 95 ? 'var(--green)' : rate >= 85 ? 'var(--yellow)' : 'var(--red)';
                const bgColor = index % 2 === 0 ? '#f8f9fa' : '#ffffff';
                return (
                  <div
                    key={index}
                    style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 14px', background: bgColor, cursor: 'pointer' }}
                    onMouseOver={(e) => { e.currentTarget.style.background = 'rgba(25,118,210,0.1)'; }}
                    onMouseOut={(e) => { e.currentTarget.style.background = bgColor; }}
                    onClick={() => setSelectedParam(param.name)}
                  >
                    <span style={{ color: '#333', marginRight: 12, wordBreak: 'break-word', flex: 1 }}>{param.name}</span>
                    <span style={{ fontWeight: 600, color, whiteSpace: 'nowrap' }}>{rate}%</span>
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

