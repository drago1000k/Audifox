'use client';

import React, { useState } from 'react';
import { X, Plus, Trash2 } from 'lucide-react';
import type { PronunciationRule } from '@/lib/textUtils';

interface PronunciationModalProps {
  isOpen: boolean;
  onClose: () => void;
  rules: PronunciationRule[];
  onSaveRules: (rules: PronunciationRule[]) => void;
}

export default function PronunciationModal({
  isOpen,
  onClose,
  rules,
  onSaveRules,
}: PronunciationModalProps) {
  const [original, setOriginal] = useState('');
  const [spoken, setSpoken] = useState('');

  if (!isOpen) return null;

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const orig = original.trim();
    const spk = spoken.trim();
    if (!orig || !spk) return;
    const next: PronunciationRule[] = [
      ...rules.filter((r) => r.original.toLowerCase() !== orig.toLowerCase()),
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, original: orig, spoken: spk },
    ];
    onSaveRules(next);
    setOriginal('');
    setSpoken('');
  }

  function handleDelete(id: string) {
    onSaveRules(rules.filter((r) => r.id !== id));
  }

  const inputCls = 'bg-[#241A13] border-[#FFF5E6]/[0.08] text-[#F5EFE6] placeholder-[#A69B8D]/65';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[85vh] sm:max-h-[75vh] flex flex-col rounded-t-3xl sm:rounded-3xl shadow-2xl border bg-[#1C1510] border-[#FFF5E6]/[0.08] text-[#F5EFE6]"
      >
        {/* Centered Header */}
        <div className="relative flex items-center justify-center px-5 py-3.5 border-b border-current/10 shrink-0">
          <h3 className="font-semibold text-sm sm:text-base tracking-tight">Từ điển</h3>
          <button
            onClick={onClose}
            className="absolute right-3 opacity-70 hover:opacity-100 p-2 rounded-full hover:bg-white/10"
            aria-label="Đóng"
          >
            <X size={17} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          <form onSubmit={handleAdd} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={original}
              onChange={(e) => setOriginal(e.target.value)}
              placeholder="Từ gốc (vd: Skill, Boss)"
              className={`min-w-0 flex-1 px-3 py-2 min-h-[40px] rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 ${inputCls}`}
            />
            <input
              type="text"
              value={spoken}
              onChange={(e) => setSpoken(e.target.value)}
              placeholder="Cách đọc (vd: sờ kiu, bót)"
              className={`min-w-0 flex-1 px-3 py-2 min-h-[40px] rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 ${inputCls}`}
            />
            <button
              type="submit"
              disabled={!original.trim() || !spoken.trim()}
              className="px-4 py-2 min-h-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#12100E] text-sm font-bold flex items-center justify-center gap-1 transition-colors shrink-0"
            >
              <Plus size={16} /> Thêm
            </button>
          </form>

          {rules.length === 0 ? (
            <div className="text-center py-7 text-[#A69B8D] text-xs sm:text-sm border border-dashed border-[#FFF5E6]/[0.12] rounded-xl">
              Chưa có từ nào. Ví dụ: <code className="px-1.5 py-0.5 bg-black/25 rounded text-[#F5EFE6]">Skill</code> →{' '}
              <code className="px-1.5 py-0.5 bg-black/25 rounded text-amber-400">sờ kiu</code>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {rules.map((rule) => (
                <div
                  key={rule.id}
                  className="relative rounded-xl px-3.5 py-2.5 border transition-colors bg-[#241A13] border-[#FFF5E6]/[0.08] hover:border-amber-500/45"
                >
                  <button
                    onClick={() => handleDelete(rule.id)}
                    className="absolute top-2 right-2 p-1 rounded-md opacity-60 hover:opacity-100 hover:bg-red-500/15 text-red-400 transition-opacity"
                    title="Xóa"
                  >
                    <Trash2 size={13} />
                  </button>
                  <div className="pr-6 text-xs sm:text-sm font-medium break-words">
                    {rule.original} <span className="text-[#A69B8D]">→</span>{' '}
                    <span className="text-amber-400">{rule.spoken}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
