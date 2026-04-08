import { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { WorkTimeSettings } from "./WorkTimeSettings";
import { IslandConfiguration } from "./IslandConfiguration";
import { DatabaseConfigForm } from "./DatabaseConfig";
import { MachineCatalogPage } from "./MachineCatalogPage";
import { settingsApi } from "../services/api";
import { SystemSettings } from "../types";
import { useStore } from "../store/useStore";


const AutoScrollToggle: React.FC = () => {
  const { autoScrollEnabled, setAutoScrollEnabled } = useStore();
  return (
    <div className="form-grid" style={{ alignItems: 'center' }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <input
          type="checkbox"
          checked={autoScrollEnabled}
          onChange={(e) => setAutoScrollEnabled(e.target.checked)}
        />
        <span>监控页自动向下滚动</span>
      </label>
      <div style={{ color: '#666', fontSize: 12 }}>
        开启后页面将以缓慢速度自动向下滚动，触底后回到顶部循环；用户交互时暂停30秒
      </div>
    </div>
  );
};

const ThemeToggle: React.FC = () => {
  const { monitorTheme, setMonitorTheme } = useStore();
  return (
    <div className="form-grid" style={{ alignItems: 'center' }}>
      <div style={{ marginBottom: 6, fontWeight: 600 }}>监控面板主题</div>
      <div style={{ display: 'flex', gap: 16 }}>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <input
            type="radio"
            name="monitorTheme"
            checked={monitorTheme === 'dark'}
            onChange={() => setMonitorTheme('dark')}
          />
          <span>🌙 深色主题</span>
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <input
            type="radio"
            name="monitorTheme"
            checked={monitorTheme === 'light'}
            onChange={() => setMonitorTheme('light')}
          />
          <span>☀ 浅色主题</span>
        </label>
      </div>
      <div style={{ color: '#666', fontSize: 12 }}>
        选择新监控面板的主题颜色，设置将自动保存到本地浏览器
      </div>
    </div>
  );
};

const MainFiltersAndViewDefaults: React.FC = () => {
  const { showMainFilters, setShowMainFilters, defaultViewMode, setDefaultViewMode, cardStyle, setCardStyle } = useStore();
  return (
    <div className="form-grid" style={{ gap: 12 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <input
          type="checkbox"
          checked={showMainFilters}
          onChange={(e) => setShowMainFilters(e.target.checked)}
        />
        <span>在主页面显示 时间范围/设备 筛选（默认隐藏）</span>
      </label>
      <div>
        <div style={{ marginBottom: 6, fontWeight: 600 }}>默认启动视图</div>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginRight: 16 }}>
          <input
            type="radio"
            name="defaultViewMode"
            checked={defaultViewMode === 'cards'}
            onChange={() => setDefaultViewMode('cards')}
          />
          <span>卡片视图</span>
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <input
            type="radio"
            name="defaultViewMode"
            checked={defaultViewMode === 'table'}
            onChange={() => setDefaultViewMode('table')}
          />
          <span>列表视图</span>
        </label>
      </div>
      <div>
        <div style={{ marginBottom: 6, fontWeight: 600 }}>卡片显示模式</div>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginRight: 16 }}>
          <input
            type="radio"
            name="cardStyle"
            checked={cardStyle === 'v1'}
            onChange={() => setCardStyle('v1')}
          />
          <span>卡片</span>
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginRight: 16 }}>
          <input
            type="radio"
            name="cardStyle"
            checked={cardStyle === 'v2'}
            onChange={() => setCardStyle('v2')}
          />
          <span>响应式</span>
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <input
            type="radio"
            name="cardStyle"
            checked={cardStyle === 'horizontal'}
            onChange={() => setCardStyle('horizontal')}
          />
          <span>横向</span>
        </label>
        <div style={{ color: '#666', fontSize: 12, marginTop: 4 }}>
          横向模式仅在全屏模式下生效，以紧凑方式展示设备状态灯和持续时间
        </div>
      </div>
      <div style={{ color: '#666', fontSize: 12 }}>
        以上配置将被持久保存于本机（浏览器）并在后续启动时自动应用。
      </div>
    </div>
  );
};

export const SettingsPage: React.FC = () => {
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"worktime" | "islands" | "catalog" | "database">("worktime");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "success" | "error">("idle");
  const queryClient = useQueryClient();

  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await settingsApi.getSystemSettings();
      setSettings(data);
    } catch (err) {
      setError("系统设置加载失败，请稍后重试");
      console.error("Failed to load settings:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleWorkTimeUpdate = async (workTimeSettings: any) => {
    try {
      setSaveStatus("saving");
      await settingsApi.updateWorkTimeSettings(workTimeSettings);
      setSaveStatus("success");
      if (settings) {
        setSettings({ ...settings, workTime: workTimeSettings });
      }
      setTimeout(() => setSaveStatus("idle"), 2000);
    } catch (err) {
      setSaveStatus("error");
      console.error("Failed to update work time settings:", err);
      setTimeout(() => setSaveStatus("idle"), 3000);
    }
  };

  const handleIslandsUpdate = async (islands: any[]) => {
    try {
      setSaveStatus("saving");
      await settingsApi.updateIslandConfigurations(islands);
      // Invalidate caches so主页面实时生效
      queryClient.invalidateQueries({ queryKey: ['island-configs'] });
      setSaveStatus("success");
      if (settings) {
        setSettings({ ...settings, islands });
      }
      setTimeout(() => setSaveStatus("idle"), 2000);
    } catch (err) {
      setSaveStatus("error");
      console.error("Failed to update island configurations:", err);
      setTimeout(() => setSaveStatus("idle"), 3000);
    }
  };

  if (loading) {
    return (
      <div className="settings-page">
        <div className="settings-loading">
          <div className="loading-spinner"></div>
          <div>正在加载设置...</div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="settings-page">
        <div className="settings-error">
          <div className="error-message">{error}</div>
          <button className="retry-button" onClick={loadSettings}>
            重新加载
          </button>
        </div>
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="settings-page">
        <div className="settings-error">
          <div className="error-message">暂无可用的系统设置</div>
        </div>
      </div>
    );
  }

  return (
    <div className="settings-page">
      <div className="settings-header">
        <h1 className="settings-title">系统配置</h1>
        <div className="settings-description">管理自动刷新策略、工序岛设备分配与数据库连接</div>
      </div>

      {saveStatus !== "idle" && (
        <div className={`save-status ${saveStatus}`}>
          {saveStatus === "saving" && "正在保存更改..."}
          {saveStatus === "success" && "保存成功"}
          {saveStatus === "error" && "保存失败，请重试"}
        </div>
      )}

      <div className="settings-tabs">
        <button
          className={`tab-button ${activeTab === "worktime" ? "active" : ""}`}
          onClick={() => setActiveTab("worktime")}
        >
          自动刷新
        </button>
        <button
          className={`tab-button ${activeTab === "islands" ? "active" : ""}`}
          onClick={() => setActiveTab("islands")}
        >
          工序岛配置
        </button>
        <button
          className={`tab-button ${activeTab === "catalog" ? "active" : ""}`}
          onClick={() => setActiveTab("catalog")}
        >
          设备目录
        </button>
        <button
          className={`tab-button ${activeTab === "database" ? "active" : ""}`}
          onClick={() => setActiveTab("database")}
        >
          数据库配置
        </button>
      </div>

      <div className="settings-content">
        {activeTab === "worktime" && (
          <div>
            <div className="settings-section">
              <div className="section-header">
                <h2 className="section-title">显示与滚动</h2>
                <div className="section-subtitle">控制主页面筛选展示、默认视图与自动滚动</div>
              </div>
              <MainFiltersAndViewDefaults />
              <div style={{ height: 8 }} />
              <AutoScrollToggle />
              <div style={{ height: 16 }} />
              <ThemeToggle />
            </div>
            <WorkTimeSettings
              settings={settings.workTime}
              onUpdate={handleWorkTimeUpdate}
              saving={saveStatus === "saving"}
            />
          </div>
        )}
        {activeTab === "islands" && (
          <IslandConfiguration
            islands={settings.islands}
            onUpdate={handleIslandsUpdate}
            saving={saveStatus === "saving"}
          />
        )}
        {activeTab === "catalog" && (
          <MachineCatalogPage />
        )}
        {activeTab === "database" && (
          <DatabaseConfigForm saving={saveStatus === "saving"} />
        )}
      </div>
    </div>
  );
};