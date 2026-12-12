import subprocess, os, glob
vid = r'C:\Users\meira\Downloads\PsychoQuiz\_video'
imgs = sorted(glob.glob(os.path.join(vid, '[0-9][0-9]_*.png')))
assert imgs, 'no images'
args = ['ffmpeg', '-y']
for i in imgs:
    args += ['-loop', '1', '-t', '3.4', '-i', i]
parts = []
filt = []
n = len(imgs)
for idx in range(n):
    filt.append(f'[{idx}:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=0x0a0014,setsar=1,fps=30,fade=t=in:st=0:d=0.4,fade=t=out:st=3.0:d=0.4[v{idx}]')
    parts.append(f'[v{idx}]')
filt.append(''.join(parts) + f'concat=n={n}:v=1:a=0[out]')
out = os.path.join(r'C:\Users\meira\Downloads\PsychoQuiz', 'QUIZPOP_demo.mp4')
args += ['-filter_complex', ';'.join(filt), '-map', '[out]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', out]
print('slides:', [os.path.basename(i) for i in imgs])
r = subprocess.run(args, capture_output=True, text=True)
print('exit', r.returncode)
if r.returncode != 0:
    print(r.stderr[-2500:])
else:
    print('written', out, os.path.getsize(out))
