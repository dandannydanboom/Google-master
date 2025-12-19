
import React from 'react';
import { SheetData } from '../types';

interface SpreadsheetTableProps {
  data: SheetData | null;
  loading: boolean;
}

const SpreadsheetTable: React.FC<SpreadsheetTableProps> = ({ data, loading }) => {
  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-full space-y-4">
        <div className="w-12 h-12 border-4 border-slate-100 border-t-blue-600 rounded-full animate-spin"></div>
        <p className="text-slate-400 font-bold text-xs uppercase tracking-widest">Streaming Cells</p>
      </div>
    );
  }

  if (!data || !data.values || data.values.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full bg-white rounded-3xl border-2 border-dashed border-slate-100 p-12 text-center">
        <div className="bg-slate-50 p-6 rounded-full mb-6">
          <svg className="w-10 h-10 text-slate-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4" />
          </svg>
        </div>
        <h3 className="text-slate-800 font-bold">Workspace Empty</h3>
        <p className="text-sm text-slate-400 mt-2 max-w-xs mx-auto">Sync a Google Sheet from the sidebar to visualize and edit data here.</p>
      </div>
    );
  }

  const rows = data.values;
  const header = rows[0] || [];
  const body = rows.slice(1);

  return (
    <div className="flex-1 bg-white border border-slate-200 rounded-2xl shadow-sm flex flex-col overflow-hidden">
      <div className="overflow-auto custom-scrollbar flex-1 relative">
        <table className="min-w-full table-fixed border-collapse">
          <thead className="sticky top-0 z-20">
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className="w-12 px-3 py-3 text-center text-[10px] font-bold text-slate-400 uppercase sticky left-0 z-30 bg-slate-50 border-r border-slate-200">#</th>
              {header.map((cell, idx) => (
                <th
                  key={idx}
                  className="px-6 py-3 text-left text-[10px] font-bold text-slate-500 uppercase tracking-widest min-w-[180px] border-r border-slate-200 last:border-r-0"
                >
                  {cell || `Column ${String.fromCharCode(65 + idx)}`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-slate-100">
            {body.map((row, rowIdx) => (
              <tr key={rowIdx} className="hover:bg-blue-50/30 transition-colors group">
                <td className="w-12 px-3 py-3 text-center text-[10px] font-bold text-slate-300 bg-slate-50/50 sticky left-0 z-10 border-r border-slate-100 group-hover:text-blue-500">
                  {rowIdx + 2}
                </td>
                {header.map((_, cellIdx) => (
                  <td
                    key={cellIdx}
                    className="px-6 py-3 text-sm text-slate-600 whitespace-nowrap overflow-hidden text-ellipsis border-r border-slate-50 last:border-r-0 font-medium"
                    title={row[cellIdx] || ''}
                  >
                    {row[cellIdx]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-6 py-3 bg-slate-50/80 border-t border-slate-100 flex justify-between items-center">
        <div className="flex items-center space-x-4">
           <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Rows: {body.length}</span>
           <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Cols: {header.length}</span>
        </div>
        <span className="text-[10px] font-bold text-blue-500 uppercase tracking-widest">{data.range}</span>
      </div>
    </div>
  );
};

export default SpreadsheetTable;
