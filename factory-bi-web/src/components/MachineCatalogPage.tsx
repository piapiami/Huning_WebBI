import { useEffect, useMemo, useState } from 'react';
import { machineCatalogApi } from '../services/api';
import type { MachineCatalogItem } from '../types';

export const MachineCatalogPage: React.FC = () => {
  const [items, setItems] = useState<MachineCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createForm, setCreateForm] = useState<{ id: string; name: string; groupId: string }>({ id: '', name: '', groupId: '' });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<{ name: string; groupId: string }>({ name: '', groupId: '' });

  const load = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await machineCatalogApi.getAll();
      setItems(data);
    } catch (e: any) {
      setError(e?.message || '加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const onCreate = async () => {
    const id = parseInt(createForm.id, 10);
    const name = createForm.name.trim();
    const groupId = createForm.groupId ? parseInt(createForm.groupId, 10) : undefined;
    if (!id || !name) { alert('请填写ID和名称'); return; }
    await machineCatalogApi.create({ id, name, groupId: isNaN(groupId as any) ? undefined : groupId });
    setCreateForm({ id: '', name: '', groupId: '' });
    await load();
  };

  const startEdit = (item: MachineCatalogItem) => {
    setEditingId(item.id);
    setEditForm({ name: item.name, groupId: item.groupId?.toString() ?? '' });
  };

  const cancelEdit = () => { setEditingId(null); };

  const saveEdit = async (id: number) => {
    const name = editForm.name.trim();
    const groupId = editForm.groupId ? parseInt(editForm.groupId, 10) : undefined;
    if (!name) { alert('名称必填'); return; }
    await machineCatalogApi.update(id, { name, groupId: isNaN(groupId as any) ? undefined : groupId });
    setEditingId(null);
    await load();
  };

  const onDelete = async (id: number) => {
    if (!confirm(`确认删除设备 ${id}?`)) return;
    await machineCatalogApi.delete(id);
    await load();
  };

  const sorted = useMemo(() => [...items].sort((a,b)=>a.id-b.id), [items]);

  if (loading) return <div className="settings-loading"><div className="loading-spinner"></div><div>正在加载...</div></div>;
  if (error) return <div className="settings-error"><div className="error-message">{error}</div><button className="retry-button" onClick={load}>重试</button></div>;

  return (
    <div className="settings-section">
      <div className="section-header">
        <h2 className="section-title">设备目录</h2>
        <div className="section-subtitle">维护基础设备信息（ID与设备状态ID一致）</div>
      </div>

      <div className="form-grid" style={{gridTemplateColumns:'repeat(6, minmax(0, 1fr))'}}>
        <input placeholder="ID" value={createForm.id} onChange={e=>setCreateForm({...createForm, id:e.target.value})} />
        <input placeholder="名称" value={createForm.name} onChange={e=>setCreateForm({...createForm, name:e.target.value})} />
        <input placeholder="分组(可选)" value={createForm.groupId} onChange={e=>setCreateForm({...createForm, groupId:e.target.value})} />
        <button className="primary" onClick={onCreate}>新增</button>
      </div>

      <div style={{overflowX:'auto', marginTop:16}}>
        <table className="data-table">
          <thead>
            <tr>
              <th style={{width:100}}>ID</th>
              <th>名称</th>
              <th style={{width:120}}>分组</th>
              <th style={{width:220}}>更新时间</th>
              <th style={{width:200}}>操作</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map(item => (
              <tr key={item.id}>
                <td>{item.id}</td>
                <td>
                  {editingId === item.id ? (
                    <input value={editForm.name} onChange={e=>setEditForm({...editForm, name:e.target.value})} />
                  ) : item.name}
                </td>
                <td>
                  {editingId === item.id ? (
                    <input value={editForm.groupId} onChange={e=>setEditForm({...editForm, groupId:e.target.value})} />
                  ) : (item.groupId ?? '')}
                </td>
                <td>{new Date(item.updateTime).toLocaleString()}</td>
                <td>
                  {editingId === item.id ? (
                    <>
                      <button className="primary" onClick={()=>saveEdit(item.id)}>保存</button>
                      <button onClick={cancelEdit}>取消</button>
                    </>
                  ) : (
                    <>
                      <button onClick={()=>startEdit(item)}>编辑</button>
                      <button className="danger" onClick={()=>onDelete(item.id)}>删除</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

