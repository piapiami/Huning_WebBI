import React, { useEffect, useState } from 'react';
import { DatabaseConfig } from '../types';
import { settingsApi } from '../services/api';

interface Props {
  onSaved?: () => void;
  saving?: boolean;
}

const defaultConfig: DatabaseConfig = {
  driver: 'MSSQL',
  server: 'localhost',
  instance: '',
  database: 'QDAS_DATA',
  username: '',
  password: '',
  trustedConnection: true,
  encrypt: false,
  trustServerCertificate: true,
};

export const DatabaseConfigForm: React.FC<Props> = ({ onSaved, saving }) => {
  const [config, setConfig] = useState<DatabaseConfig>(defaultConfig);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        const data = await settingsApi.getDatabaseConfig();
        // 如果密码是掩码（********），清空它让用户重新输入
        if (data.password === '********') {
          data.password = '';
        }
        setConfig({ ...defaultConfig, ...data });
      } catch (e) {
        setError('数据库配置加载失败');
        console.error(e);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const update = (patch: Partial<DatabaseConfig>) => setConfig((c) => ({ ...c, ...patch }));

  const handleTest = async () => {
    try {
      setTesting(true);
      setTestResult(null);
      const res = await settingsApi.testDatabaseConnection(config);
      setTestResult(res);
    } catch (e: any) {
      setTestResult({ success: false, message: e?.message || '测试失败' });
    } finally {
      setTesting(false);
    }
  };

  const [applying, setApplying] = useState(false);

  const handleSave = async () => {
    try {
      setApplying(true);
      setSaveMsg(null);
      const result = await settingsApi.applyDatabaseConfig(config);
      if (result.success) {
        setSaveMsg(result.message);
        onSaved?.();
      } else {
        setSaveMsg(result.message || '应用失败');
      }
    } catch (e: any) {
      setSaveMsg(e?.message || '应用失败');
    } finally {
      setApplying(false);
    }
  };

  if (loading) {
    return (
      <div className="settings-section">
        <div className="settings-loading"><div className="loading-spinner"></div>正在加载数据库配置...</div>
      </div>
    );
  }

  if (error) {
    return <div className="error-message">{error}</div>;
  }

  return (
    <div className="settings-section">
      <h2 className="section-title">数据库配置</h2>
      <div className="form-grid">
        <label>
          <span>数据库驱动</span>
          <select value={config.driver || 'MSSQL'} onChange={(e) => update({ driver: e.target.value as any })}>
            <option value="MSSQL">MSSQL</option>
          </select>
        </label>
        <label>
          <span>服务器</span>
          <input type="text" value={config.server} onChange={(e) => update({ server: e.target.value })} />
        </label>
        <label>
          <span>实例</span>
          <input type="text" placeholder="可选，如 MSSQLSERVER" value={config.instance || ''} onChange={(e) => update({ instance: e.target.value })} />
        </label>
        <div className="inline" style={{ gridColumn: '1 / -1' }}>
          <label className="inline"><input type="radio" name="auth" checked={!!config.trustedConnection} onChange={() => update({ trustedConnection: true })} /> <span>Windows 身份验证</span></label>
          <label className="inline" style={{ marginLeft: 16 }}><input type="radio" name="auth" checked={!config.trustedConnection} onChange={() => update({ trustedConnection: false })} /> <span>用户名/密码</span></label>
        </div>
        {!config.trustedConnection && (
          <>
            <label>
              <span>名称</span>
              <input type="text" value={config.username || ''} onChange={(e) => update({ username: e.target.value })} />
            </label>
            <label>
              <span>密码</span>
              <input type="password" value={config.password || ''} onChange={(e) => update({ password: e.target.value })} />
            </label>
          </>
        )}
        <label>
          <span>数据库</span>
          <input type="text" value={config.database} onChange={(e) => update({ database: e.target.value })} />
        </label>
        <label className="inline">
          <input type="checkbox" checked={config.encrypt} onChange={(e) => update({ encrypt: e.target.checked })} />
          <span>使用加密的连接 (Encrypt)</span>
        </label>
        <label className="inline">
          <input type="checkbox" checked={config.trustServerCertificate} onChange={(e) => update({ trustServerCertificate: e.target.checked })} />
          <span>信任服务器证书 (TrustServerCertificate)</span>
        </label>
      </div>

      <div className="form-actions">
        <button className="primary" onClick={handleTest} disabled={testing || applying}>
          {testing ? '测试中…' : '测试连接'}
        </button>
        <button onClick={handleSave} disabled={saving || applying}>
          {applying ? '应用中…' : '保存并应用'}
        </button>
      </div>

      {testResult && (
        <div className={`notice ${testResult.success ? 'success' : 'error'}`}>
          {testResult.message}
        </div>
      )}
      {saveMsg && <div className={`notice ${saveMsg.includes('失败') ? 'error' : 'success'}`}>{saveMsg}</div>}
      <div className="help-text">提示：点击"保存并应用"后，配置将立即生效，无需重启服务。</div>
    </div>
  );
};

export default DatabaseConfigForm;

