'use client';

import { useEffect, useState, useMemo } from 'react';
import { FiSearch, FiFilter, FiDownload } from 'react-icons/fi';
import ExcelJS from 'exceljs';

interface InventoryItem {
  id: string;
  productId: string;
  warehouseId: string;
  productName: string;
  warehouseName: string;
  warehouseArchived: boolean;
  availableQuantity: number;
  reservedQuantity: number;
  totalQuantity: number;
  minQuantity: number;
  lastUpdated: string;
}

export default function InventoryPage() {
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showArchivedWh, setShowArchivedWh] = useState(false);
  const [sortKey, setSortKey] = useState('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [invRes, prodRes, whRes] = await Promise.all([
          fetch('/api/inventory'),
          fetch('/api/products'),
          fetch('/api/warehouses'),
        ]);
        const [invData, products, warehouses] = await Promise.all([
          invRes.json(), prodRes.json(), whRes.json(),
        ]);

        const enriched = (invData || []).map((item: any) => {
          const product = (products || []).find((p: any) => p.id === item.productId) || {};
          const warehouse = (warehouses || []).find((w: any) => w.id === item.warehouseId) || {};
          return {
            ...item,
            productName: product.name || 'Unknown Product',
            warehouseName: warehouse.name || 'Unknown Warehouse',
            warehouseArchived: warehouse.status === 'ARCHIVED',
            minQuantity: product.minQuantity || 0,
          };
        });

        setInventory(enriched);
      } catch (error) {
        console.error('Failed to fetch inventory:', error);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  // Derived filter options
  const warehouses = useMemo(() => [...new Set(inventory.map(i => i.warehouseName))], [inventory]);

  const handleSort = (key: string) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('asc'); }
  };

  // Filtered list
  const filtered = useMemo(() => {
    const base = inventory.filter(item => {
      if (!showArchivedWh && item.warehouseArchived) return false;
      const matchSearch = !search ||
        item.productName.toLowerCase().includes(search.toLowerCase()) ||
        item.warehouseName.toLowerCase().includes(search.toLowerCase());
      const matchWarehouse = !warehouseFilter || item.warehouseName === warehouseFilter;
      const status = item.availableQuantity === 0 ? 'out'
        : item.availableQuantity <= item.minQuantity ? 'low' : 'good';
      const matchStatus = !statusFilter || status === statusFilter;
      return matchSearch && matchWarehouse && matchStatus;
    });
    if (!sortKey) return base;
    return [...base].sort((a, b) => {
      const av = String((a as any)[sortKey] ?? '');
      const bv = String((b as any)[sortKey] ?? '');
      return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });
  }, [inventory, search, warehouseFilter, statusFilter, showArchivedWh, sortKey, sortDir]);

  const exportXLS = async () => {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Stock ERP';
    wb.created = new Date();

    const ws = wb.addWorksheet('Inventory', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    const columns = [
      { header: 'Product Name',  key: 'productName',        width: 28 },
      { header: 'Warehouse',     key: 'warehouseName',      width: 22 },
      { header: 'Available Qty', key: 'availableQuantity',  width: 14 },
      { header: 'Reserved Qty',  key: 'reservedQuantity',   width: 14 },
      { header: 'Total Qty',     key: 'totalQuantity',      width: 12 },
      { header: 'Min Qty',       key: 'minQuantity',        width: 10 },
      { header: 'Status',        key: 'status',             width: 14 },
      { header: 'Last Updated',  key: 'lastUpdated',        width: 16 },
    ];
    ws.columns = columns;

    // Style header row (app theme: blue header, white text)
    const headerRow = ws.getRow(1);
    headerRow.height = 26;
    headerRow.eachCell(cell => {
      cell.font = { bold: true, size: 12, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = {
        top:    { style: 'thin',   color: { argb: 'FF1D4ED8' } },
        bottom: { style: 'medium', color: { argb: 'FF1E3A8A' } },
        left:   { style: 'thin',   color: { argb: 'FF1D4ED8' } },
        right:  { style: 'thin',   color: { argb: 'FF1D4ED8' } },
      };
    });
    // Header stays visible while scrolling; column filters enabled.
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };

    // Add data rows
    filtered.forEach((item, idx) => {
      const status = item.availableQuantity === 0 ? 'Out of Stock'
        : item.availableQuantity <= item.minQuantity ? 'Low Stock' : 'In Stock';
      const row = ws.addRow({
        productName:       item.productName,
        warehouseName:     item.warehouseName,
        availableQuantity: item.availableQuantity,
        reservedQuantity:  item.reservedQuantity || 0,
        totalQuantity:     item.totalQuantity,
        minQuantity:       item.minQuantity,
        status,
        lastUpdated:       item.lastUpdated ? new Date(item.lastUpdated).toLocaleDateString('en-IN') : '',
      });

      // Alternating row background
      const bg = idx % 2 === 0 ? 'FFFFFFFF' : 'FFF9FAFB';
      row.eachCell(cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.font = { size: 11 };
        cell.alignment = { vertical: 'middle' };
        cell.border = {
          top:    { style: 'hair', color: { argb: 'FFE5E7EB' } },
          bottom: { style: 'hair', color: { argb: 'FFE5E7EB' } },
          left:   { style: 'hair', color: { argb: 'FFE5E7EB' } },
          right:  { style: 'hair', color: { argb: 'FFE5E7EB' } },
        };
      });

      // Color-code Status cell
      const statusCell = row.getCell('status');
      statusCell.font = {
        size: 11, bold: true,
        color: { argb: status === 'In Stock' ? 'FF166534' : status === 'Low Stock' ? 'FF92400E' : 'FF991B1B' },
      };
    });

    // Download
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inventory-${new Date().toISOString().slice(0, 10)}.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Summary stats (from filtered list)
  const totalQty = filtered.reduce((s, i) => s + i.totalQuantity, 0);
  const availableQty = filtered.reduce((s, i) => s + i.availableQuantity, 0);

  // Actual last updated from data
  const lastUpdated = inventory.length
    ? new Date(Math.max(...inventory.map(i => new Date(i.lastUpdated || 0).getTime())))
        .toLocaleDateString()
    : '—';

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-blue-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">

      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-4xl font-bold text-gray-900">Inventory Management</h1>
          <p className="mt-2 text-gray-600">Monitor stock levels across all warehouses</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={() => exportXLS()}
            className="flex items-center gap-2 bg-green-600 text-white px-4 py-2.5 rounded-xl font-semibold shadow-md hover:bg-green-700 text-sm"
          >
            <FiDownload className="w-4 h-4" />
            Export XLS
          </button>
          <div className="bg-gradient-to-r from-blue-500 to-purple-600 text-white px-5 py-2.5 rounded-xl font-semibold shadow-lg text-sm">
            Last Updated: {lastUpdated}
          </div>
        </div>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-gradient-to-br from-blue-500 to-blue-700 rounded-2xl p-6 text-white shadow-xl">
          <p className="text-blue-100 text-sm font-medium uppercase tracking-wide">Showing Items</p>
          <p className="text-4xl font-bold mt-2">{filtered.length}</p>
          <p className="text-blue-200 text-xs mt-1">of {inventory.length} total</p>
        </div>
        <div className="bg-gradient-to-br from-green-500 to-green-700 rounded-2xl p-6 text-white shadow-xl">
          <p className="text-green-100 text-sm font-medium uppercase tracking-wide">Total Quantity</p>
          <p className="text-4xl font-bold mt-2">{totalQty}</p>
        </div>
        <div className="bg-gradient-to-br from-purple-500 to-purple-700 rounded-2xl p-6 text-white shadow-xl">
          <p className="text-purple-100 text-sm font-medium uppercase tracking-wide">Available Quantity</p>
          <p className="text-4xl font-bold mt-2">{availableQty}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
        <div className="flex flex-col md:flex-row gap-3">
          {/* Search */}
          <div className="flex-1 relative">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
            <input
              type="text"
              placeholder="Search by product or warehouse..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>
          {/* Warehouse filter */}
          <div className="flex items-center gap-2">
            <FiFilter className="text-gray-400 w-4 h-4 shrink-0" />
            <select
              value={warehouseFilter}
              onChange={e => setWarehouseFilter(e.target.value)}
              className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500"
            >
              <option value="">All Warehouses</option>
              {warehouses.map(w => <option key={w} value={w}>{w}</option>)}
            </select>
          </div>
          {/* Status filter */}
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500"
          >
            <option value="">All Statuses</option>
            <option value="good">In Stock</option>
            <option value="low">Low Stock</option>
            <option value="out">Out of Stock</option>
          </select>
          {/* Clear filters */}
          {(search || warehouseFilter || statusFilter) && (
            <button
              onClick={() => { setSearch(''); setWarehouseFilter(''); setStatusFilter(''); }}
              className="px-3 py-2 text-sm text-red-600 hover:bg-red-50 rounded-lg border border-red-200 whitespace-nowrap"
            >
              Clear
            </button>
          )}
          <label
            onClick={() => setShowArchivedWh(v => !v)}
            className="flex items-center gap-2 cursor-pointer select-none text-sm text-gray-600 whitespace-nowrap"
          >
            <div className={`relative w-10 h-5 rounded-full transition-colors ${showArchivedWh ? 'bg-blue-600' : 'bg-gray-300'}`}>
              <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${showArchivedWh ? 'translate-x-5' : 'translate-x-0'}`} />
            </div>
            Show Archived
          </label>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl shadow-xl border border-gray-100 overflow-hidden">
        <div className="bg-gradient-to-r from-gray-50 to-gray-100 px-6 py-4 border-b border-gray-200">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold text-gray-800">Inventory Details</h2>
            <div className="flex items-center gap-4 text-sm text-gray-600">
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 bg-green-500 rounded-full inline-block" />In Stock</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 bg-yellow-500 rounded-full inline-block" />Low Stock</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 bg-red-500 rounded-full inline-block" />Out of Stock</span>
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th onClick={() => handleSort('productName')} className="px-6 py-4 text-left text-xs font-semibold text-gray-600 uppercase tracking-wide cursor-pointer select-none hover:bg-gray-100 dark:hover:bg-slate-600">Product {sortKey === 'productName' ? (sortDir === 'asc' ? '▲' : '▼') : ''}</th>
                <th onClick={() => handleSort('warehouseName')} className="px-6 py-4 text-left text-xs font-semibold text-gray-600 uppercase tracking-wide hidden sm:table-cell cursor-pointer select-none hover:bg-gray-100 dark:hover:bg-slate-600">Warehouse {sortKey === 'warehouseName' ? (sortDir === 'asc' ? '▲' : '▼') : ''}</th>
                <th onClick={() => handleSort('availableQuantity')} className="px-6 py-4 text-right text-xs font-semibold text-gray-600 uppercase tracking-wide cursor-pointer select-none hover:bg-gray-100 dark:hover:bg-slate-600">Available {sortKey === 'availableQuantity' ? (sortDir === 'asc' ? '▲' : '▼') : ''}</th>
                <th onClick={() => handleSort('reservedQuantity')} className="px-6 py-4 text-right text-xs font-semibold text-gray-600 uppercase tracking-wide hidden md:table-cell cursor-pointer select-none hover:bg-gray-100 dark:hover:bg-slate-600">Reserved {sortKey === 'reservedQuantity' ? (sortDir === 'asc' ? '▲' : '▼') : ''}</th>
                <th onClick={() => handleSort('totalQuantity')} className="px-6 py-4 text-right text-xs font-semibold text-gray-600 uppercase tracking-wide cursor-pointer select-none hover:bg-gray-100 dark:hover:bg-slate-600">Total {sortKey === 'totalQuantity' ? (sortDir === 'asc' ? '▲' : '▼') : ''}</th>
                <th className="px-6 py-4 text-right text-xs font-semibold text-gray-600 uppercase tracking-wide hidden md:table-cell">Min Qty</th>
                <th className="px-6 py-4 text-left text-xs font-semibold text-gray-600 uppercase tracking-wide hidden md:table-cell">Last Updated</th>
                <th className="px-6 py-4 text-center text-xs font-semibold text-gray-600 uppercase tracking-wide">Status</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-gray-400">
                    No inventory records found{search || warehouseFilter || statusFilter ? ' for the selected filters' : ''}.
                  </td>
                </tr>
              ) : filtered.map((item) => {
                const status = item.availableQuantity === 0 ? 'out'
                  : item.availableQuantity <= item.minQuantity ? 'low' : 'good';
                return (
                  <tr key={item.id} className={`hover:bg-gray-50 transition-colors duration-150 ${item.warehouseArchived ? 'opacity-60' : ''}`}>
                    <td className="px-6 py-4 text-sm font-medium text-gray-900">{item.productName}</td>
                    <td className="px-6 py-4 text-sm text-gray-600 hidden sm:table-cell">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span>{item.warehouseName}</span>
                        {item.warehouseArchived && (
                          <span className="rounded-full px-2 py-0.5 text-xs font-semibold bg-orange-100 text-orange-700">
                            ARCHIVED
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm text-right font-semibold text-gray-900">{item.availableQuantity}</td>
                    <td className="px-6 py-4 text-sm text-right text-gray-600 hidden md:table-cell">{item.reservedQuantity || 0}</td>
                    <td className="px-6 py-4 text-sm text-right font-semibold text-gray-900">{item.totalQuantity}</td>
                    <td className="px-6 py-4 text-sm text-right text-gray-500 hidden md:table-cell">{item.minQuantity}</td>
                    <td className="px-6 py-4 text-sm text-gray-500 hidden md:table-cell">
                      {item.lastUpdated ? new Date(item.lastUpdated).toLocaleDateString() : '—'}
                    </td>
                    <td className="px-6 py-4 text-center">
                      <span className={`inline-flex px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${
                        status === 'good' ? 'bg-green-100 text-green-700' :
                        status === 'low'  ? 'bg-yellow-100 text-yellow-700' :
                                            'bg-red-100 text-red-700'
                      }`}>
                        {status === 'good' ? 'In Stock' : status === 'low' ? 'Low Stock' : 'Out of Stock'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer row count */}
        {filtered.length > 0 && (
          <div className="px-6 py-3 border-t border-gray-100 bg-gray-50 text-xs text-gray-500">
            Showing {filtered.length} of {inventory.length} records
          </div>
        )}
      </div>
    </div>
  );
}
