import React, { useEffect, useState } from 'react';
import { UsersRound, Plus, X, LogIn, RefreshCw, Check, Pencil, Trash2, Loader2 } from 'lucide-react';
import { api, setState, toast } from './store';

const states = { unknown: '尚未登录', loading: '正在检测', ready: '已检测到登录', saved: '已保存会话 · 待检测', closed: '窗口已关闭 · 会话保留', expired: '需要登录', verification: '需要验证', unavailable: '连接异常' };
export function DoubaoAccounts({ onClose }) {
  const [data, setData] = useState(null), [name, setName] = useState(''), [busy, setBusy] = useState(''), [error, setError] = useState(''), [editing, setEditing] = useState(null), [remove, setRemove] = useState(null);
  const accept = result => { setData(result); setState({ doubao: result }); };
  useEffect(() => {
    let alive = true;
    const refresh = async () => { try { const result = await api('/doubao'); if (alive) { setData(result); setState({ doubao: result }); } } catch (e) { if (alive) setError(e.message); } };
    refresh(); const timer = setInterval(refresh, 3500); return () => { alive = false; clearInterval(timer); };
  }, []);
  const action = async (key, fn) => {
    setBusy(key); setError(''); try { accept(await fn()); } catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const add = event => { event.preventDefault(); void action('add', async () => { const result = await api('/doubao', { method: 'POST', body: { name } }); setName(''); toast('豆包账号已添加，请打开登录'); return result; }); };
  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><section className="modal doubao-accounts" role="dialog" aria-modal="true" aria-label="豆包账号"><header><div><h2><UsersRound size={20}/>豆包账号</h2><p>多个账号，各自登录，随时切换。</p></div><button className="icon-button" aria-label="关闭豆包账号" onClick={onClose}><X size={18}/></button></header>
    <div className="doubao-summary"><div><span className="field-eyebrow">当前账号</span><strong>{data?.accounts.find(a => a.id === data.activeId)?.name || '还没有选择账号'}</strong></div><span>{data?.accounts.length || 0} 个账号</span></div>
    <div className="doubao-content">
      <form className="doubao-add" onSubmit={add}><input aria-label="新豆包账号名称" placeholder="账号备注，例如：日常创作" maxLength={40} value={name} onChange={e => setName(e.target.value)}/><button className="primary" type="submit" disabled={!!busy || !name.trim()}><Plus size={15}/>添加账号</button></form>
      {error && <p className="doubao-error" role="alert">{error}</p>}
      {!data && !error && <div className="panel-empty"><Loader2 className="spin"/><p>正在读取账号列表</p></div>}
      {data?.accounts.length === 0 && <div className="doubao-empty"><UsersRound size={32}/><h3>添加第一个豆包账号</h3><p>取一个方便辨认的名字，再打开豆包官方登录页。<br/>密码和验证码直接在官方页面填写。</p></div>}
      <div className="doubao-grid">{data?.accounts.map((a, index) => <article className={`doubao-account ${a.active ? 'current' : ''}`} key={a.id}>
        <div className="doubao-account-head"><div className="doubao-account-avatar">{String(index + 1).padStart(2, '0')}</div><div><strong>{a.name}</strong><span className={`doubao-state ${a.state}`}><i/>{states[a.state] || '待检测'}</span></div>{a.active && <span className="doubao-current"><Check size={11}/>当前</span>}</div>
        {editing?.id === a.id ? <form className="doubao-rename" onSubmit={e => { e.preventDefault(); void action('rename', async () => { const r = await api(`/doubao/${a.id}`, { method: 'PUT', body: { name: editing.name } }); setEditing(null); return r; }); }}><input aria-label={`重命名 ${a.name}`} maxLength={40} value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })}/><button className="secondary" disabled={!!busy}>保存</button><button className="icon-button" type="button" aria-label="取消重命名" onClick={() => setEditing(null)}><X size={14}/></button></form> : null}
        {a.message && <p className="doubao-message">{a.message}</p>}
        <div className="doubao-account-actions"><button className="secondary" disabled={!!busy || !data.desktopAvailable} onClick={() => action(a.id, () => api(`/doubao/${a.id}/open`, { method: 'POST', body: {} }))}>{busy === a.id ? <Loader2 size={13} className="spin"/> : <LogIn size={13}/>}登录 / 重新登录</button><button className="secondary" disabled={!!busy || !data.desktopAvailable} onClick={() => action('check-' + a.id, () => api(`/doubao/${a.id}/check`, { method: 'POST', body: {} }))}><RefreshCw size={13}/>检测</button></div>
        <div className="doubao-account-footer"><button className={a.active ? 'doubao-selected' : 'secondary compact'} disabled={!!busy || a.active} onClick={() => action('select', async () => { const r = await api(`/doubao/${a.id}/select`, { method: 'POST', body: {} }); toast(`当前豆包账号：${a.name}`); return r; })}>{a.active ? '当前选中账号' : '设为当前账号'}</button><button className="icon-button" aria-label={`重命名 ${a.name}`} disabled={!!busy} onClick={() => setEditing({ id: a.id, name: a.name })}><Pencil size={13}/></button><button className="icon-button" aria-label={`移除 ${a.name}`} disabled={!!busy || a.taskCount > 0} onClick={() => setRemove(a)}><Trash2 size={13}/></button></div>
      </article>)}</div>
      {remove && <div className="doubao-remove" role="alert"><p>移除“{remove.name}”？将关闭该账号窗口并从列表移除。本机登录资料仍保留。</p><button className="secondary" onClick={() => setRemove(null)}>保留账号</button><button className="primary" disabled={!!busy} onClick={() => action('remove', async () => { const r = await api(`/doubao/${remove.id}`, { method: 'DELETE' }); setRemove(null); return r; })}>确认移除</button></div>}
      <div className="doubao-scope"><strong>在画布中使用豆包</strong><p>启用后，文字、图片、视频节点使用当前豆包账号的网页会话。提示词、参考素材和生成结果都通过画布处理，不需要 API Key。音频接口保持原设置。</p><p>文字、图片和视频均通过所选账号的豆包网页执行。不同账号可能显示不同版本的创作入口；页面控件、参考上传或结果无法确认时会停止并说明原因，不会自动重发。</p>{data?.generationReady && <button className="primary" disabled={!!busy || !data.activeId} onClick={() => action('enable', async () => { const r = await api('/doubao/enable', { method: 'POST', body: {} }); setState({ settings: r.settings }); toast('画布文字、图片、视频已切换为豆包网页'); return r.doubao; })}>将豆包用于画布文字、图片和视频</button>}<p>{data?.desktopAvailable ? '只在首次登录或登录失效时，需要操作豆包官方窗口。' : '账号登录窗口请在 Windows 桌面版使用。'}连接模块端口：{data?.port || '检测中'}。</p></div>
    </div><footer className="modal-actions"><button className="secondary" onClick={onClose}>返回画布</button></footer>
  </section></div>;
}
