import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const maxDuration = 25;

const VOICES = [
  'vi-VN-HoaiMyNeural',
  'vi-VN-NamMinhNeural',
  'en-US-AriaNeural',
  'en-US-JennyNeural',
  'en-US-GuyNeural',
  'en-US-AndrewNeural',
  'en-GB-SoniaNeural',
  'en-GB-RyanNeural',
];

// Minimal valid 24kHz 48kbps mono silent MP3 frame for punctuation-only segments
const SILENT_MP3_FRAME = Buffer.from(
  '//PkxAAAAAAAAAAAAAAAAAAAAAAASW5mbwAAAA8AAAAEAAABIADAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMAAAAATGF2YzU4LjU0AAAAAAAAAAAAAAAAAAAAJAAAAAAAAAAAA=',
  'base64'
);

function sanitizeForSSML(text: string): string {
  return text
    // Strip invalid XML 1.0 control characters and non-characters that break SSML
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFE\uFFFF]/g, '')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    // Normalize curly quotes and dashes to standard ASCII
    .replace(/[\u201C\u201D\u201E\u201F\u00AB\u00BB]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u2013\u2014\u2015\u2500]/g, '-')
    // Collapse repeated dots/ellipses and repeated dashes that can stall Edge TTS
    .replace(/…+/g, '.')
    .replace(/\.{3,}/g, '.')
    .replace(/-{2,}/g, '-')
    .replace(/\s+/g, ' ')
    .normalize('NFC')
    .trim();
}

function escapeSSML(text: string): string {
  return sanitizeForSSML(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeRate(rate: unknown): string {
  return typeof rate === 'string' && /^[+-]?\d{1,3}%$/.test(rate.trim()) ? rate.trim() : '+0%';
}

function sanitizePitch(pitch: unknown): string {
  return typeof pitch === 'string' && /^[+-]?\d{1,3}Hz$/.test(pitch.trim()) ? pitch.trim() : '+0Hz';
}

// Use msedge-tts via WebSocket to get audio stream
async function synthesize(
  text: string,
  voice: string,
  rate: string,
  pitch: string
): Promise<Buffer> {
  const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts');
  const tts = new MsEdgeTTS();

  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(escapeSSML(text), { rate, pitch });

    return await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      let settled = false;
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          tts.close();
        } catch {}
        reject(new Error('TTS timeout after 4500ms'));
      }, 4500);

      audioStream.on('data', (chunk: Buffer) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });

      audioStream.on('end', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        const buf = Buffer.concat(chunks);
        if (buf.length === 0) {
          reject(new Error('Empty audio buffer from upstream TTS'));
          return;
        }
        resolve(buf);
      });

      audioStream.on('error', (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        reject(err);
      });
    });
  } finally {
    try {
      tts.close();
    } catch {
      // ignore close errors
    }
  }
}

async function synthesizeWithRetry(
  text: string,
  voice: string,
  rate: string,
  pitch: string
): Promise<Buffer> {
  let lastErr: unknown;
  const retryDelays = [0, 150, 350];
  for (let attempt = 0; attempt < retryDelays.length; attempt++) {
    if (retryDelays[attempt] > 0) {
      await new Promise((r) => setTimeout(r, retryDelays[attempt]));
    }
    try {
      return await synthesize(text, voice, rate, pitch);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[TTS Attempt ${attempt + 1}/${retryDelays.length} failed]`, {
        msg,
        textSnippet: text,
      });
    }
  }
  throw lastErr;
}

export async function POST(req: NextRequest) {
  let debugSnippet = '';
  let debugVoice = '';
  try {
    const body = await req.json();
    const {
      text = '',
      voice = 'vi-VN-HoaiMyNeural',
      rate = '+0%',
      pitch = '+0Hz',
    } = body;

    if (!text || typeof text !== 'string') {
      return NextResponse.json(
        { status: 400, error: 'text is required' },
        { status: 400 }
      );
    }

    const cleanedText = sanitizeForSSML(text);
    debugSnippet = cleanedText;
    if (!cleanedText) {
      return NextResponse.json(
        { status: 400, error: 'text is empty after sanitization' },
        { status: 400 }
      );
    }

    if (!/[\p{L}\p{N}]/u.test(cleanedText)) {
      return new NextResponse(new Uint8Array(SILENT_MP3_FRAME), {
        status: 200,
        headers: {
          'Content-Type': 'audio/mpeg',
          'Cache-Control': 'public, max-age=86400',
          'Content-Length': SILENT_MP3_FRAME.length.toString(),
        },
      });
    }

    if (cleanedText.length > 600) {
      return NextResponse.json(
        { status: 400, error: 'Text too long; keep under 600 chars per chunk' },
        { status: 400 }
      );
    }

    const validVoice = VOICES.includes(voice) ? voice : VOICES[0];
    debugVoice = validVoice;
    const validRate = sanitizeRate(rate);
    const validPitch = sanitizePitch(pitch);
    const audioBuffer = await synthesizeWithRetry(cleanedText, validVoice, validRate, validPitch);

    return new NextResponse(new Uint8Array(audioBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'public, max-age=86400',
        'Content-Length': audioBuffer.length.toString(),
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'TTS synthesis failed';
    console.error('[TTS Error]', {
      msg,
      voice: debugVoice,
      textSnippet: debugSnippet,
      stack: err instanceof Error ? err.stack : undefined,
    });
    return NextResponse.json(
      { status: 500, error: msg, detail: msg, code: 'TTS_SYNTHESIS_FAILED' },
      { status: 500 }
    );
  }
}

// Quick test endpoint
export async function GET() {
  return NextResponse.json({
    status: 'ok',
    voices: VOICES,
    message: 'POST { text, voice, rate, pitch } to get audio/mpeg',
  });
}