'use client';

import React, { useState } from 'react';
import { X, Bug, Lightbulb, Send, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';

interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentTitle?: string;
  currentUrl?: string;
  defaultEmail?: string;
}

export default function FeedbackModal({
  isOpen,
  onClose,
  currentTitle = '',
  currentUrl = '',
  defaultEmail = '',
}: FeedbackModalProps) {
  const [type, setType] = useState<'bug' | 'suggestion'>('bug');
  const [message, setMessage] = useState('');
  const [contactEmail, setContactEmail] = useState(defaultEmail);
  const [includeContext, setIncludeContext] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (!isOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const trimmed = message.trim();
    if (trimmed.length < 4) {
      setErrorMsg('Vui lòng nhập nội dung chi tiết (ít nhất 4 ký tự).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          message: trimmed,
          contactEmail: contactEmail.trim() || undefined,
          context: includeContext
            ? {
                title: currentTitle || undefined,
                url: currentUrl || undefined,
                userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
              }
            : undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Không thể gửi phản hồi lúc này.');
        return;
      }

      setSuccessMsg(data.message || 'Đã gửi phản hồi thành công. Cảm ơn bạn!');
      setMessage('');
    } catch {
      setErrorMsg('Lỗi kết nối khi gửi phản hồi. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-3xl p-4 sm:p-6 shadow-2xl border bg-[#1C1510] border-[#FFF5E6]/[0.08] text-[#F5EFE6]">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-bold text-base sm:text-lg tracking-tight">Báo cáo / Góp ý</h3>
          <button
            type="button"
            onClick={onClose}
            className="opacity-70 hover:opacity-100 p-2 rounded-full hover:bg-white/10 transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center"
            aria-label="Đóng"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {/* Type Picker */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setType('bug')}
              className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                type === 'bug'
                  ? 'bg-red-500/15 border-red-500/50 text-red-400'
                  : 'border-[#FFF5E6]/10 bg-white/[0.03] text-[#A69B8D] hover:bg-white/[0.06]'
              }`}
            >
              <Bug size={14} /> Báo lỗi
            </button>
            <button
              type="button"
              onClick={() => setType('suggestion')}
              className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                type === 'suggestion'
                  ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                  : 'border-[#FFF5E6]/10 bg-white/[0.03] text-[#A69B8D] hover:bg-white/[0.06]'
              }`}
            >
              <Lightbulb size={14} /> Góp ý
            </button>
          </div>

          {/* Message */}
          <div>
            <label className="block text-xs font-medium opacity-80 mb-1.5">
              Nội dung chi tiết
            </label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={4}
              placeholder={
                type === 'bug'
                  ? 'Mô tả lỗi bạn gặp phải (ví dụ: không đọc được chương, giọng đọc bị ngắt...)'
                  : 'Chia sẻ ý tưởng hoặc tính năng bạn muốn Audifox cải thiện...'
              }
              className="w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500 bg-[#241A13] border-[#FFF5E6]/[0.08] text-[#F5EFE6] placeholder-[#A69B8D]/65"
            />
          </div>

          {/* Optional Contact Email */}
          <div>
            <label className="block text-xs font-medium opacity-80 mb-1.5">
              Email liên hệ (tuỳ chọn)
            </label>
            <input
              type="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="email@example.com"
              className="w-full h-10 px-3.5 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500 bg-[#241A13] border-[#FFF5E6]/[0.08] text-[#F5EFE6] placeholder-[#A69B8D]/65"
            />
          </div>

          {/* Context Checkbox */}
          {(currentTitle || currentUrl) && (
            <label className="flex items-start gap-2 text-xs cursor-pointer opacity-85">
              <input
                type="checkbox"
                checked={includeContext}
                onChange={(e) => setIncludeContext(e.target.checked)}
                className="mt-0.5 accent-[#8B5CF6]"
              />
              <span className="min-w-0">
                Đính kèm ngữ cảnh chương hiện tại
                {currentTitle && (
                  <span className="block opacity-70 truncate max-w-[300px] mt-0.5">
                    {currentTitle}
                  </span>
                )}
              </span>
            </label>
          )}

          {errorMsg && (
            <div className="px-3 py-2 rounded-xl border border-red-500/30 bg-red-500/10 text-red-400 text-xs flex items-center gap-2">
              <AlertCircle size={14} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="px-3 py-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 text-xs flex items-center gap-2">
              <CheckCircle2 size={14} className="shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-current/15 text-xs font-medium hover:bg-white/5"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:brightness-110 disabled:opacity-60 text-[#12100E] text-xs font-bold flex items-center gap-1.5 transition-all"
            >
              {submitting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              {submitting ? 'Đang gửi...' : 'Gửi phản hồi'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
