// Turns whatever bro uploads into something every browser and phone can play.
// The original file is never changed.
import { spawn } from 'node:child_process';

const run = (cmd, args) => new Promise((resolve, reject) => {
  const p = spawn(cmd, args, { windowsHide: true });
  let out = '', err = '';
  p.stdout.on('data', d => out += d);
  p.stderr.on('data', d => err = (err + d).slice(-2000));
  p.on('error', reject);
  p.on('close', c => c === 0 ? resolve(out) : reject(new Error(err || `${cmd} exited ${c}`)));
});

const MAX_REVIEW_BITRATE = 12_000_000;

export async function prepare(src, ext, outBase) {
  const info = JSON.parse(await run('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', src]));
  const v = info.streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const a = info.streams.find(s => s.codec_type === 'audio');
  if (!v && !a) throw new Error('No video or audio in this file');
  const duration = Number(info.format.duration) || 0;
  const thumb = `${outBase}.jpg`;

  if (!v) {
    let play = src;
    if (!['.mp3', '.m4a', '.wav'].includes(ext)) {
      play = `${outBase}.play.mp3`;
      await run('ffmpeg', ['-v', 'error', '-y', '-i', src, '-vn', '-b:a', '256k', play]);
    }
    await run('ffmpeg', ['-v', 'error', '-y', '-i', src, '-filter_complex',
      'color=0x2A2C31:s=1280x480[bg];[0:a]aformat=channel_layouts=mono,showwavespic=s=1280x480:colors=0xFFB21A[w];[bg][w]overlay=format=auto',
      '-frames:v', '1', thumb]);
    return { kind: 'audio', play, thumb, duration, fps: 25 };
  }

  const [n, d] = (v.avg_frame_rate || '25/1').split('/').map(Number);
  const fps = n && d ? n / d : 25;
  const videoOk = v.codec_name === 'h264' && v.pix_fmt === 'yuv420p' && Number(info.format.bit_rate || 0) <= MAX_REVIEW_BITRATE;
  const audioOk = !a || ['aac', 'mp3'].includes(a.codec_name);
  let play = src;
  if (!(videoOk && audioOk && ext === '.mp4')) {
    play = `${outBase}.play.mp4`;
    const fit = "scale='if(gt(iw,ih),trunc(min(1920,iw)/2)*2,-2)':'if(gt(iw,ih),-2,trunc(min(1920,ih)/2)*2)'";
    await run('ffmpeg', ['-v', 'error', '-y', '-i', src, '-map', '0:v:0', '-map', '0:a:0?',
      ...(videoOk ? ['-c:v', 'copy'] : ['-vf', fit, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p']),
      ...(audioOk ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k']),
      '-movflags', '+faststart', play]);
  }
  await run('ffmpeg', ['-v', 'error', '-y', '-ss', String(Math.min(1, duration / 3)), '-i', src, '-frames:v', '1', '-vf', 'scale=480:-2', thumb]);
  return { kind: 'video', play, thumb, duration, fps };
}
