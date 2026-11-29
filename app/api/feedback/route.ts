import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

interface FeedbackPayload {
  type?: 'bug' | 'suggestion';
  message?: string;
  contactEmail?: string;
  context?: {
    title?: string;
    url?: string;
    userAgent?: string;
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as FeedbackPayload;
    const type = body.type === 'suggestion' ? 'suggestion' : 'bug';
    const message = (body.message || '').trim();
    const contactEmail = (body.contactEmail || '').trim();

    if (!message || message.length < 4) {
      return NextResponse.json(
        { error: 'Vui lòng nhập nội dung chi tiết (ít nhất 4 ký tự).' },
        { status: 400 }
      );
    }
    if (message.length > 4000) {
      return NextResponse.json(
        { error: 'Nội dung phản hồi quá dài (tối đa 4000 ký tự).' },
        { status: 400 }
      );
    }

    const toEmail = process.env.FEEDBACK_TO_EMAIL?.trim();
    const resendKey = process.env.RESEND_API_KEY?.trim();
    const fromEmail =
      process.env.FEEDBACK_FROM_EMAIL?.trim() || 'Audifox Feedback <onboarding@resend.dev>';

    if (!toEmail || !resendKey) {
      return NextResponse.json(
        {
          error:
            'Máy chủ chưa cấu hình email nhận phản hồi (FEEDBACK_TO_EMAIL / RESEND_API_KEY).',
        },
        { status: 503 }
      );
    }

    const label = type === 'bug' ? 'Báo lỗi' : 'Góp ý';
    const subject = `[Audifox ${label}] ${
      body.context?.title ? body.context.title.slice(0, 70) : 'Phản hồi từ người dùng'
    }`;

    const lines = [
      `Loại: ${label}`,
      contactEmail ? `Email liên hệ: ${contactEmail}` : 'Email liên hệ: (không cung cấp)',
      body.context?.title ? `Truyện / Chương: ${body.context.title}` : '',
      body.context?.url ? `URL nguồn: ${body.context.url}` : '',
      body.context?.userAgent ? `Trình duyệt: ${body.context.userAgent}` : '',
      '',
      '--- Nội dung ---',
      message,
    ].filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''));

    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        subject,
        text: lines.join('\n'),
        ...(contactEmail ? { reply_to: contactEmail } : {}),
      }),
    });

    if (!resendRes.ok) {
      const errText = await resendRes.text().catch(() => '');
      console.warn('[Feedback API] Resend error:', resendRes.status, errText.slice(0, 200));
      return NextResponse.json(
        { error: 'Không thể gửi email lúc này. Vui lòng thử lại sau.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      message: 'Đã gửi phản hồi thành công. Cảm ơn bạn đã đóng góp!',
    });
  } catch {
    return NextResponse.json(
      { error: 'Yêu cầu không hợp lệ hoặc lỗi máy chủ.' },
      { status: 500 }
    );
  }
}
