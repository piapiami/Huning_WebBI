import { useState, useEffect } from "react";
import { useStore } from "../store/useStore";

interface WorkTimeSettingsProps {
  settings: {
    startTime: string;
    endTime: string;
    refreshIntervalSeconds: number;
    enabled: boolean;
    statusDistributionDefaultDays?: number;
  };
  onUpdate: (settings: any) => void;
  saving: boolean;
}

const MIN_STATUS_DISTRIBUTION_DAYS = 1;
const MAX_STATUS_DISTRIBUTION_DAYS = 365;

const normalizeStatusDistributionDays = (value: unknown): number => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 30;
  const rounded = Math.trunc(parsed);
  return Math.min(MAX_STATUS_DISTRIBUTION_DAYS, Math.max(MIN_STATUS_DISTRIBUTION_DAYS, rounded));
};

export const WorkTimeSettings: React.FC<WorkTimeSettingsProps> = ({
  settings,
  onUpdate,
  saving
}) => {
  const [formData, setFormData] = useState({
    ...settings,
    statusDistributionDefaultDays: normalizeStatusDistributionDays(settings.statusDistributionDefaultDays),
  });
  const [hasChanges, setHasChanges] = useState(false);
  const { setSchedule } = useStore();

  useEffect(() => {
    setFormData({
      ...settings,
      statusDistributionDefaultDays: normalizeStatusDistributionDays(settings.statusDistributionDefaultDays),
    });
    setHasChanges(false);
  }, [settings]);

  useEffect(() => {
    const changed =
      formData.startTime !== settings.startTime ||
      formData.endTime !== settings.endTime ||
      formData.refreshIntervalSeconds !== settings.refreshIntervalSeconds ||
      formData.enabled !== settings.enabled ||
      normalizeStatusDistributionDays(formData.statusDistributionDefaultDays) !== normalizeStatusDistributionDays(settings.statusDistributionDefaultDays);
    setHasChanges(changed);
  }, [formData, settings]);

  const handleInputChange = (field: string, value: any) => {
    setFormData(prev => ({
      ...prev,
      [field]: value
    }));
  };

  const handleSave = () => {
    const normalizedDays = normalizeStatusDistributionDays(formData.statusDistributionDefaultDays);
    const nextSettings = {
      ...formData,
      statusDistributionDefaultDays: normalizedDays,
    };
    onUpdate(nextSettings);
    setSchedule({
      start: formData.startTime,
      end: formData.endTime,
      intervalSeconds: formData.refreshIntervalSeconds,
      enabled: formData.enabled,
      statusDistributionDefaultDays: normalizedDays,
    });
  };

  const handleReset = () => {
    setFormData({
      ...settings,
      statusDistributionDefaultDays: normalizeStatusDistributionDays(settings.statusDistributionDefaultDays),
    });
  };

  const getPreviewText = () => {
    if (!formData.enabled) {
      return "自动刷新已关闭";
    }
    return `工作时段 ${formData.startTime} - ${formData.endTime}，每 ${formData.refreshIntervalSeconds} 秒刷新一次；运行状态分布默认最近 ${normalizeStatusDistributionDays(formData.statusDistributionDefaultDays)} 天`;
  };

  return (
    <div className="work-time-settings">
      <div className="settings-section">
        <div className="section-header">
          <h2 className="section-title">自动刷新策略</h2>
          <div className="section-description">配置工作时间段与刷新频率，保持数据实时性</div>
        </div>

        <div className="settings-form">
          <div className="form-group">
            <label className="form-label">
              <span className="label-text">开启自动刷新</span>
              <span className="label-description">在工作时段内自动同步数据</span>
            </label>
            <div className="form-control">
              <label className="toggle-switch">
                <input
                  type="checkbox"
                  checked={formData.enabled}
                  onChange={(e) => handleInputChange("enabled", e.target.checked)}
                />
                <span className="toggle-slider"></span>
              </label>
              <span className="toggle-label">
                {formData.enabled ? "已开启" : "已关闭"}
              </span>
            </div>
          </div>

          <div className={`time-settings ${!formData.enabled ? "disabled" : ""}`}>
            <div className="form-group">
              <label className="form-label">
                <span className="label-text">开始时间</span>
                <span className="label-description">自动刷新的起始时间</span>
              </label>
              <div className="form-control">
                <input
                  type="time"
                  value={formData.startTime}
                  onChange={(e) => handleInputChange("startTime", e.target.value)}
                  disabled={!formData.enabled}
                  className="time-input"
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">
                <span className="label-text">结束时间</span>
                <span className="label-description">自动刷新的截止时间</span>
              </label>
              <div className="form-control">
                <input
                  type="time"
                  value={formData.endTime}
                  onChange={(e) => handleInputChange("endTime", e.target.value)}
                  disabled={!formData.enabled}
                  className="time-input"
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">
                <span className="label-text">刷新间隔（秒）</span>
                <span className="label-description">建议 10-60 秒，间隔过短会增加系统压力</span>
              </label>
              <div className="form-control">
                <input
                  type="number"
                  min="5"
                  max="300"
                  step="5"
                  value={formData.refreshIntervalSeconds}
                  onChange={(e) => handleInputChange("refreshIntervalSeconds", parseInt(e.target.value) || 20)}
                  disabled={!formData.enabled}
                  className="number-input"
                />
                <span className="input-unit">秒</span>
              </div>
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">
              <span className="label-text">运行状态分布默认天数</span>
              <span className="label-description">用于新旧监控面板“运行状态分布”弹窗的默认时间范围</span>
            </label>
            <div className="form-control">
              <input
                type="number"
                min={MIN_STATUS_DISTRIBUTION_DAYS}
                max={MAX_STATUS_DISTRIBUTION_DAYS}
                step="1"
                value={normalizeStatusDistributionDays(formData.statusDistributionDefaultDays)}
                onChange={(e) => handleInputChange("statusDistributionDefaultDays", normalizeStatusDistributionDays(e.target.value))}
                className="number-input"
              />
              <span className="input-unit">天</span>
            </div>
          </div>

          <div className="settings-preview">
            <div className="preview-header">规则预览</div>
            <div className="preview-content">{getPreviewText()}</div>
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
              {saving ? "保存中..." : "保存"}
            </button>
          </div>
        </div>
      </div>

      <div className="settings-help">
        <div className="help-header">使用建议</div>
        <div className="help-content">
          <ul>
            <li>仅在工作时段内自动刷新，避免非生产时间的无效请求。</li>
            <li>刷新频率越高，数据越及时，但也会提升服务器负载。</li>
            <li>关闭自动刷新后，可通过页面右上角按钮手动刷新。</li>
          </ul>
        </div>
      </div>
    </div>
  );
};
