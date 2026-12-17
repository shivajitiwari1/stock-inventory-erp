'use client';

import { useCallback, useEffect, useState } from 'react';
import { FiLayers, FiBox, FiPlus, FiEdit2, FiArchive, FiCheck, FiX } from 'react-icons/fi';
import { useAuth } from '@/components/AuthContext';

interface Category { id: string; name: string; parentId: string | null; status: string }
interface Uom { id: string; code: string; name: string; conversion: string | null; status: string }

const input = 'px-3 py-2 text-sm border border-gray-300 dark:border-slate-600 rounded-lg bg-gray-50 dark:bg-slate-700 text-gray-900 dark:text-slate-100';

export default function MastersPage() {
  const { canDo } = useAuth();
  const [categories, setCategories] = useState<Category[]>([]);
  const [uoms, setUoms] = useState<Uom[]>([]);
  const [message, setMessage] = useState('');
  const [catForm, setCatForm] = useState({ name: '', parentId: '' });
  const [uomForm, setUomForm] = useState({ code: '', name: '', conversion: '' });
  const [editing, setEditing] = useState<{ entity: string; id: string } | null>(null);
  const [editValue, setEditValue] = useState('');

  const canEdit = canDo('settings', 'edit');

  const load = useCallback(async () => {
    const [catRes, uomRes] = await Promise.all([
      fetch('/api/masters/categories'),
      fetch('/api/masters/uoms'),
    ]);
    if (catRes.ok) setCategories(await catRes.json());
    if (uomRes.ok) setUoms(await uomRes.json());
  }, []);

  useEffect(() => { load(); }, [load]);

  const create = async (entity: 'categories' | 'uoms') => {
    setMessage('');
    const body = entity === 'categories'
      ? { name: catForm.name, parentId: catForm.parentId || null }
      : { code: uomForm.code, name: uomForm.name, conversion: uomForm.conversion ? Number(uomForm.conversion) : null };
    const res = await fetch(`/api/masters/${entity}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) { setMessage(data.error ?? 'Create failed'); return; }
    setMessage(`${entity === 'categories' ? 'Category' : 'UOM'} created`);
    if (entity === 'categories') setCatForm({ name: '', parentId: '' });
    else setUomForm({ code: '', name: '', conversion: '' });
    load();
  };

  const rename = async (entity: 'categories' | 'uoms') => {
    if (!editing || !editValue.trim()) return;
    const field = entity === 'categories' ? 'name' : 'name';
    const res = await fetch(`/api/masters/${entity}/${editing.id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [field]: editValue }),
    });
    const data = await res.json();
    setMessage(res.ok ? 'Updated' : (data.error ?? 'Update failed'));
    setEditing(null);
    load();
  };

  const archive = async (entity: 'categories' | 'uoms', id: string) => {
    if (!window.confirm('Archive this record? It stays in history but is marked inactive.')) return;
    const res = await fetch(`/api/masters/${entity}/${id}`, { method: 'DELETE' });
    const data = await res.json();
    setMessage(res.ok ? 'Archived' : (data.error ?? 'Archive failed'));
    load();
  };

  const statusChip = (status: string) => (
    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${status === 'ACTIVE' ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300' : 'bg-gray-100 text-gray-500 dark:bg-slate-700 dark:text-slate-400'}`}>
      {status}
    </span>
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-800 dark:text-slate-100">Master Data</h1>
        <p className="text-sm text-gray-500 dark:text-slate-400">Categories and units of measurement used across documents</p>
      </div>
      {message && <p className="text-sm text-gray-600 dark:text-slate-300">{message}</p>}

      <div className="grid lg:grid-cols-2 gap-4">
        {/* Categories */}
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-200 dark:border-slate-700 flex items-center gap-2">
            <FiLayers className="text-blue-600" />
            <h2 className="font-semibold text-gray-800 dark:text-slate-200">Categories</h2>
          </div>
          {canEdit && (
            <div className="px-4 py-3 flex gap-2 border-b border-gray-100 dark:border-slate-700">
              <input value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} placeholder="Category name" className={`${input} flex-1`} />
              <select value={catForm.parentId} onChange={(e) => setCatForm({ ...catForm, parentId: e.target.value })} className={input}>
                <option value="">No parent</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button onClick={() => create('categories')} disabled={!catForm.name.trim()} className="px-3 py-2 bg-blue-600 text-white rounded-lg disabled:opacity-50"><FiPlus /></button>
            </div>
          )}
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-gray-500 dark:text-slate-400 bg-gray-50 dark:bg-slate-700/50">
              <tr><th className="px-4 py-2">Name</th><th className="px-4 py-2">Parent</th><th className="px-4 py-2">Status</th><th className="px-4 py-2 text-right">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
              {categories.length === 0 ? <tr><td colSpan={4} className="px-4 py-8 text-center text-gray-400">No categories yet</td></tr>
                : categories.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-2 text-gray-800 dark:text-slate-200">
                      {editing?.entity === 'categories' && editing.id === c.id ? (
                        <input value={editValue} onChange={(e) => setEditValue(e.target.value)} className={`${input} py-1`} autoFocus />
                      ) : c.name}
                    </td>
                    <td className="px-4 py-2 text-gray-500 dark:text-slate-400">{categories.find((p) => p.id === c.parentId)?.name ?? '—'}</td>
                    <td className="px-4 py-2">{statusChip(c.status)}</td>
                    <td className="px-4 py-2">
                      <div className="flex justify-end gap-1">
                        {canEdit && editing?.entity === 'categories' && editing.id === c.id ? (
                          <>
                            <button onClick={() => rename('categories')} className="p-1.5 text-green-600 hover:bg-green-50 dark:hover:bg-slate-700 rounded"><FiCheck /></button>
                            <button onClick={() => setEditing(null)} className="p-1.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-700 rounded"><FiX /></button>
                          </>
                        ) : canEdit && (
                          <>
                            <button onClick={() => { setEditing({ entity: 'categories', id: c.id }); setEditValue(c.name); }} className="p-1.5 text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-700 rounded"><FiEdit2 /></button>
                            <button onClick={() => archive('categories', c.id)} className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-slate-700 rounded"><FiArchive /></button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        {/* UOM */}
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-200 dark:border-slate-700 flex items-center gap-2">
            <FiBox className="text-purple-600" />
            <h2 className="font-semibold text-gray-800 dark:text-slate-200">Units of Measurement</h2>
          </div>
          {canEdit && (
            <div className="px-4 py-3 flex gap-2 border-b border-gray-100 dark:border-slate-700">
              <input value={uomForm.code} onChange={(e) => setUomForm({ ...uomForm, code: e.target.value.toUpperCase() })} placeholder="Code" className={`${input} w-24`} />
              <input value={uomForm.name} onChange={(e) => setUomForm({ ...uomForm, name: e.target.value })} placeholder="Name" className={`${input} flex-1`} />
              <input type="number" min="0" step="any" value={uomForm.conversion} onChange={(e) => setUomForm({ ...uomForm, conversion: e.target.value })} placeholder="Factor" className={`${input} w-24`} />
              <button onClick={() => create('uoms')} disabled={!uomForm.code.trim() || !uomForm.name.trim()} className="px-3 py-2 bg-blue-600 text-white rounded-lg disabled:opacity-50"><FiPlus /></button>
            </div>
          )}
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-gray-500 dark:text-slate-400 bg-gray-50 dark:bg-slate-700/50">
              <tr><th className="px-4 py-2">Code</th><th className="px-4 py-2">Name</th><th className="px-4 py-2 text-right">Factor</th><th className="px-4 py-2">Status</th><th className="px-4 py-2 text-right">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
              {uoms.length === 0 ? <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-400">No units yet</td></tr>
                : uoms.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2 font-mono text-gray-800 dark:text-slate-200">{u.code}</td>
                    <td className="px-4 py-2 text-gray-700 dark:text-slate-300">
                      {editing?.entity === 'uoms' && editing.id === u.id ? (
                        <input value={editValue} onChange={(e) => setEditValue(e.target.value)} className={`${input} py-1`} autoFocus />
                      ) : u.name}
                    </td>
                    <td className="px-4 py-2 text-right text-gray-600 dark:text-slate-400">{u.conversion ?? '—'}</td>
                    <td className="px-4 py-2">{statusChip(u.status)}</td>
                    <td className="px-4 py-2">
                      <div className="flex justify-end gap-1">
                        {canEdit && editing?.entity === 'uoms' && editing.id === u.id ? (
                          <>
                            <button onClick={() => rename('uoms')} className="p-1.5 text-green-600 hover:bg-green-50 dark:hover:bg-slate-700 rounded"><FiCheck /></button>
                            <button onClick={() => setEditing(null)} className="p-1.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-700 rounded"><FiX /></button>
                          </>
                        ) : canEdit && (
                          <>
                            <button onClick={() => { setEditing({ entity: 'uoms', id: u.id }); setEditValue(u.name); }} className="p-1.5 text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-700 rounded"><FiEdit2 /></button>
                            <button onClick={() => archive('uoms', u.id)} className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-slate-700 rounded"><FiArchive /></button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
