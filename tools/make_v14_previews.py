from PIL import Image, ImageDraw, ImageFont, ImageFilter
from pathlib import Path
import math, random
OUT=Path(__file__).resolve().parents[1]/'previews'
OUT.mkdir(exist_ok=True)
W,H=1600,900
FONT='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
BOLD='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
def f(sz,b=True): return ImageFont.truetype(BOLD if b else FONT,sz)
def rtl(d,xy,text,font,fill,anchor='mm',stroke_width=0,stroke_fill=None):
    d.text(xy,str(text),font=font,fill=fill,anchor=anchor,direction='rtl',language='he',stroke_width=stroke_width,stroke_fill=stroke_fill)
def bg(seed=1):
    im=Image.new('RGB',(W,H)); px=im.load()
    for y in range(H):
        for x in range(W):
            v=(y/H)*0.45+(x/W)*0.18
            px[x,y]=(int(17+23*v),int(9+8*v),int(40+38*v))
    d=ImageDraw.Draw(im,'RGBA'); random.seed(seed)
    for i in range(90):
        x=random.randint(0,W); y=random.randint(0,H); r=random.choice([1,2,3])
        d.ellipse((x-r,y-r,x+r,y+r),fill=(214,190,255,random.randint(20,90)))
    return im

def card(d,xy,fill,outline=(255,255,255,55),radius=24,width=2):
    d.rounded_rectangle(xy,radius=radius,fill=fill,outline=outline,width=width)

def star(d,cx,cy,outer=22,inner=9,fill='#FFE477'):
    pts=[]
    for i in range(10):
        a=-math.pi/2+i*math.pi/5
        r=outer if i%2==0 else inner
        pts.append((cx+math.cos(a)*r,cy+math.sin(a)*r))
    d.polygon(pts,fill=fill,outline='#FFF5C8')
def draw_answer():
    im=bg(8); d=ImageDraw.Draw(im,'RGBA')
    rtl(d,(W//2,70),'QUIZPOP  ·  חשיפת תשובות',f(26), '#D8C4FF')
    rtl(d,(W//2,145),'מהי עיר הבירה של איטליה?',f(52), 'white',stroke_width=1,stroke_fill=(15,5,25))
    card(d,(455,190,1145,246),(40,150,55,255),(255,255,255,170),18,2)
    rtl(d,(800,218),'✓  התשובה הנכונה: רומא',f(24),'white')
    cards=[(70,285,770,540,'#D72669','▲','מילאנו',3,15,False),(830,285,1530,540,'#177BC7','◆','רומא',12,60,True),(70,570,770,825,'#C47C0B','●','ונציה',3,15,False),(830,570,1530,825,'#16834B','■','נאפולי',2,10,False)]
    for x1,y1,x2,y2,col,shape,label,count,pct,correct in cards:
        fill=tuple(int(col[i:i+2],16) for i in (1,3,5))+(255,)
        card(d,(x1,y1,x2,y2),fill,(255,255,255,210) if correct else (255,255,255,65),26,5 if correct else 2)
        if correct: d.rounded_rectangle((x1+8,y1+8,x2-8,y2-8),radius=22,outline=(255,235,150,255),width=4)
        rtl(d,(x1+68,y1+60),shape,f(55),'white')
        rtl(d,(x1+260,y1+62),label,f(34),'white')
        d.rounded_rectangle((x1+35,y2-85,x2-180,y2-55),radius=15,fill=(0,0,0,75))
        maxw=x2-180-(x1+35)
        d.rounded_rectangle((x1+35,y2-85,x1+35+int(maxw*pct/100),y2-55),radius=15,fill=(255,255,255,230))
        rtl(d,(x2-85,y2-68),f'{count}  ·  {pct}%',f(23),'white')
        if correct:
            d.ellipse((x2-96,y1+28,x2-42,y1+82),fill=(255,255,255,245))
            d.text((x2-69,y1+55),'✓',font=f(34),fill='#16834B',anchor='mm')
    rtl(d,(W-35,H-24),'המחשת מסך תוצאות · הנתונים לדוגמה',f(15),'#C7B7E5',anchor='rs')
    im.save(OUT/'01_answer_reveal.png')

draw_answer()

def draw_leaderboard(progress=1.0):
    im=bg(12); d=ImageDraw.Draw(im,'RGBA')
    # Curtains parked near both edges, open to the content.
    for x1,x2 in [(0,130),(1470,1600)]:
        d.rectangle((x1,0,x2,H),fill=(72,27,102,205))
        for x in range(x1+15,x2,27): d.line((x,0,x,H),fill=(255,255,255,20),width=5)
        d.line((x2-5,0,x2-5,H),fill=(255,220,120,160),width=4)
    rtl(d,(800,62),'QUIZPOP  ·  תוצאות ביניים',f(26),'#D8C4FF')
    rtl(d,(800,125),'השחקנים המובילים',f(54),'white',stroke_width=1,stroke_fill=(10,4,25))
    card(d,(280,160,1320,250),(76,54,28,235),(255,221,123,210),22,3)
    rtl(d,(1190,187),'⚡  המהיר בסבב',f(23),'#FFE08A')
    rtl(d,(800,218),'נועה  ·  0.83 שניות  ·  שאלה 3',f(27),'white')
    rows=[('1','נועה',9200,12450,3250,'#D5A528'),('2','עומר',9200,11980,2780,'#8C9DBE'),('3','רוני',8600,10775,2175,'#B9784F'),('4','איתי',7780,9420,1640,'#65738C'),('5','מאיה',7000,8960,1960,'#65738C')]
    for i,(rank,name,before,total,gain,col) in enumerate(rows):
        y=275+i*112
        card(d,(240,y,1360,y+96),(255,255,255,23),(255,255,255,62),18,2)
        d.ellipse((1260,y+15,1324,y+79),fill=tuple(int(col[j:j+2],16) for j in (1,3,5))+(255,),outline=(255,255,255,150),width=2)
        d.text((1292,y+47),rank,font=f(28),fill='white',anchor='mm')
        d.ellipse((1120,y+17,1180,y+77),fill=tuple(int(col[j:j+2],16) for j in (1,3,5))+(255,))
        rtl(d,(1150,y+48),name[0],f(25),'white')
        rtl(d,(930,y+48),name,f(28),'white')
        # Main cumulative score and round-earned count-up.
        current=int(before+(total-before)*progress)
        round_current=int(gain*progress)
        rtl(d,(620,y+48),f'{current:,}',f(30),'white')
        card(d,(285,y+19,480,y+76),(255,210,79,35),(255,210,79,90),12,1)
        rtl(d,(383,y+47),f'+{round_current:,}',f(25),'#FFE28A')
        rtl(d,(180,y+48),f'{i+1}',f(20),'#D3C5E8')
    rtl(d,(W-30,H-24),'המחשת מסך · הניקוד בסיבוב נספר בנפרד מהניקוד המצטבר',f(14),'#C7B7E5',anchor='rs')
    return im

leaderboard_frames=[draw_leaderboard(p) for p in [0,.18,.38,.62,.82,1]]
leaderboard_frames[-1].save(OUT/'02_leaderboard.png')
leaderboard_frames[0].save(OUT/'02_leaderboard_countup.gif',save_all=True,append_images=leaderboard_frames[1:],duration=[300,260,260,260,500,800],loop=0,optimize=True)

def face(d,cx,cy,r,warp=0):
    # Generic non-identifying cartoon face for UI previews.
    if warp==1:
        d.ellipse((cx-r*1.2,cy-r*.85,cx+r*1.2,cy+r*.95),fill='#F3BE87',outline='#FFE5C5',width=6)
        eye_r=r*.16
    elif warp==2:
        d.ellipse((cx-r*.9,cy-r*1.22,cx+r*.9,cy+r*1.22),fill='#F3BE87',outline='#FFE5C5',width=6)
        eye_r=r*.19
    else:
        d.ellipse((cx-r,cy-r,cx+r,cy+r),fill='#F3BE87',outline='#FFE5C5',width=6)
        eye_r=r*.11
    for ex in (cx-r*.34,cx+r*.34):
        d.ellipse((ex-eye_r,cy-r*.2-eye_r,ex+eye_r,cy-r*.2+eye_r),fill='#23152D')
        d.ellipse((ex-eye_r*.35,cy-r*.28-eye_r*.35,ex-eye_r*.1,cy-r*.05),fill='white')
    d.arc((cx-r*.35,cy+r*.02,cx+r*.35,cy+r*.58),0,180,fill='#8E3544',width=max(4,int(r*.06)))
    if warp==1:
        d.ellipse((cx-r*.9,cy+r*.1,cx-r*.48,cy+r*.38),fill='#FF8CA3')
        d.ellipse((cx+r*.48,cy+r*.1,cx+r*.9,cy+r*.38),fill='#FF8CA3')

def podium_scene(stage):
    im=bg(25+stage); d=ImageDraw.Draw(im,'RGBA')
    rtl(d,(800,55),'QUIZPOP  ·  טקס הזוכים',f(26),'#D8C4FF')
    rtl(d,(800,115),'הרגע הגדול',f(56),'white')
    # lights
    d.polygon([(550,0),(700,0),(1050,690),(250,690)],fill=(255,238,160,17))
    d.polygon([(910,0),(1050,0),(1400,690),(600,690)],fill=(255,238,160,12))
    # stages show previous winners sliding left and current one centre.
    names={3:'רוני',2:'עומר',1:'נועה'}
    colors={3:'#BA7542',2:'#9EACC8',1:'#E7B932'}
    if stage==1:
        face(d,800,390,130,1); rtl(d,(800,590),'מקום שלישי',f(42),'#FFE2A0'); rtl(d,(800,650),'רוני',f(34),'white')
    elif stage==2:
        card(d,(100,270,470,570),(255,255,255,25),(255,255,255,85),25,2); face(d,285,390,75,1); rtl(d,(285,520),'מקום 3 · רוני',f(24),'white')
        face(d,1000,375,125,2); rtl(d,(1000,580),'מקום שני',f(42),'#D9E4FF'); rtl(d,(1000,640),'עומר',f(34),'white')
    elif stage==3:
        for x,y,n,w in [(100,270,'רוני',1),(360,270,'עומר',2)]:
            card(d,(x,y,x+220,y+150),(255,255,255,25),(255,255,255,85),22,2); face(d,x+110,y+68,48,w); rtl(d,(x+110,y+125),n,f(21),'white')
        face(d,1040,360,155,1); rtl(d,(1040,595),'מקום ראשון',f(48),'#FFE477'); rtl(d,(1040,660),'נועה',f(36),'white')
    else:
        for x,w,h,n,name,rank in [(330,215,190,'#A9B5D0','עומר',2),(690,265,275,'#F4CC53','נועה',1),(1050,185,150,'#C77D50','רוני',3)]:
            card(d,(x-110,280,x+110,640),(255,255,255,20),(255,255,255,90),24,2)
            face(d,x,395,70,rank)
            rtl(d,(x,520),f'{name}',f(28),'white')
            d.rounded_rectangle((x-85,565,x+85,565+h/7),radius=16,fill=w and tuple(int(n2[i:i+2],16) for i in (1,3,5))+(255,) if False else (255,255,255,0))
            d.rounded_rectangle((x-85,568,x+85,625),radius=15,fill=tuple(int(wcol[i:i+2],16) for i in (1,3,5))+(255,)) if (wcol:= {2:'#A9B5D0',1:'#F4CC53',3:'#C77D50'}[rank]) else None
            rtl(d,(x,595),f'מקום {rank}',f(18),'#20142E')
        rtl(d,(800,730),'אלופי המשחק!',f(44),'#FFE477')
    rtl(d,(W-30,H-24),'המחשת טקס הפודיום',f(14),'#C7B7E5',anchor='rs')
    return im

# podium still and animated sequence
frames=[podium_scene(i) for i in [1,2,3,4]]
for i,im in enumerate(frames,1): im.save(OUT/f'03_podium_stage_{i}.png')
frames[0].save(OUT/'03_podium_reveal.gif',save_all=True,append_images=frames[1:],duration=[1200,1200,1200,1900],loop=0,optimize=True)

def duck_frame(step):
    im=bg(44); d=ImageDraw.Draw(im,'RGBA')
    # courtroom curtains and stage
    d.rectangle((0,0,105,H),fill=(110,28,92,185)); d.rectangle((W-105,0,W,H),fill=(110,28,92,185))
    for x in range(18,110,24): d.line((x,0,x,H),fill=(255,220,230,30),width=6)
    for x in range(W-100,W-8,24): d.line((x,0,x,H),fill=(255,220,230,30),width=6)
    d.polygon([(670,0),(930,0),(1300,780),(300,780)],fill=(255,238,160,18))
    # chair/witness seat
    d.rounded_rectangle((650,455,970,730),radius=46,fill=(98,52,26,255),outline=(233,164,97,255),width=10)
    d.rounded_rectangle((700,330,920,520),radius=50,fill=(127,74,40,255),outline=(233,164,97,255),width=10)
    # participant photo frame
    d.rounded_rectangle((675,120,945,430),radius=40,fill=(255,255,255,255),outline=(255,222,130,255),width=9)
    if step < 6:
        face(d,810,272,104,0)
        rtl(d,(810,454),'תמונת המשתתף',f(18),'#FFE9BD')
    else:
        face(d,810,272,104,1)
        # sparkle accents
        for x,y in [(670,130),(950,150),(965,350),(660,350)]:
            star(d,x,y,24,10,'#FFE66D')
        rtl(d,(810,454),'עיוות מצחיק!',f(22),'#FFE66D')
    # Duck position, walks across stage from left to centre. Rounded toy mallet is revealed only late.
    x=[-130,25,190,340,465,500,500,375][min(step,7)]
    d.ellipse((x+2,700,x+180,740),fill=(0,0,0,65))
    d.ellipse((x+18,565,x+160,713),fill='#FFD83D',outline='#C98D17',width=8)
    d.ellipse((x+88,520,x+172,606),fill='#FFE65C',outline='#C98D17',width=8)
    d.polygon([(x+157,563),(x+208,581),(x+157,598)],fill='#FF922F',outline='#D16B1A')
    d.ellipse((x+134,548,x+148,568),fill='#24162B'); d.ellipse((x+137,551,x+142,557),fill='white')
    d.line((x+50,690,x+35,726),fill='#E98A1C',width=11); d.line((x+125,690,x+144,726),fill='#E98A1C',width=11)
    if step>=4 and step<=6:
        # soft foam mallet visibly pulled out from behind the duck, then raised.
        hx=x+125; hy=535 if step==4 else 455 if step==5 else 500
        d.line((hx,hy+5,hx+18,hy+88),fill='#F8F3FF',width=22)
        d.rounded_rectangle((hx-28,hy-30,hx+70,hy+8),radius=18,fill='#FF79B7',outline='white',width=6)
        d.ellipse((hx-11,hy-21,hx+3,hy-7),fill='#FFD5E8')
    if step in (5,6,7):
        rtl(d,(810,86),'בּוֹיְנְג!',f(44),'#FFE66D',stroke_width=3,stroke_fill=(67,24,75))
        for x2,y2 in [(620,160),(1000,160),(1010,410),(620,400)]: star(d,x2,y2,25,10,'#FFE66D')
    # spring cushion beside the chair: the duck taps this prop, never the participant.
    d.ellipse((540,670,735,750),fill='#df8cbe',outline='#fff0fa',width=8)
    d.arc((555,680,720,735),180,355,fill='#fff8ff',width=5)
    rtl(d,(637,710),'בּוֹיְנְג',f(17),'#53214e')
    rtl(d,(W-28,H-22),'המחשה מאוירת · פטיש ספוג צעצוע · תמונה אישית רק בהסכמה',f(14),'#D6C5EA',anchor='rs')
    return im

duck_frames=[duck_frame(i) for i in range(8)]
duck_frames[0].save(OUT/'04_duck_courtroom.gif',save_all=True,append_images=duck_frames[1:],duration=[350,350,350,350,350,350,400,750],loop=0,optimize=True)
duck_frames[-1].save(OUT/'04_duck_courtroom.png')

# One HTML gallery makes the four original previews easy to inspect together.
html='''<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>QUIZPOP V14 – תצוגות</title><style>body{margin:0;background:#140923;color:#fff;font-family:Arial,sans-serif;padding:28px}h1{text-align:center;color:#ffe58b}p{text-align:center;color:#c8b8df}.grid{max-width:1280px;margin:24px auto;display:grid;grid-template-columns:1fr 1fr;gap:20px}.card{background:#2b1648;border:1px solid #77569b;border-radius:18px;padding:14px;overflow:hidden}.card h2{margin:4px 0 12px}.card img{width:100%;display:block;border-radius:12px}.wide{grid-column:1/-1}@media(max-width:760px){.grid{grid-template-columns:1fr}.wide{grid-column:auto}}</style><h1>QUIZPOP V14 · תצוגות מסכים</h1><p>המחשות עיצוביות של השינויים החדשים, לא צילום של משחק חי.</p><div class="grid"><section class="card"><h2>חשיפת תשובות – ארבע צורות, אחוזים ומספרים</h2><img src="01_answer_reveal.png"></section><section class="card"><h2>המובילים – מהיר הסבב, וילונות וניקוד שעולה מאפס</h2><img src="02_leaderboard_countup.gif"></section><section class="card wide"><h2>טקס שלישי ← שני ← ראשון ← פודיום</h2><img src="03_podium_reveal.gif"></section><section class="card wide"><h2>בית המשפט – הברווז, כרית הבמה והעיוות המצויר</h2><img src="04_duck_courtroom.gif"></section></div></html>'''
(OUT/'index.html').write_text(html,encoding='utf-8')
print('PREVIEWS',*[p.name for p in sorted(OUT.iterdir())])
