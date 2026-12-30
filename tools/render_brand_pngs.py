#!/usr/bin/env python3
"""BAZ Variant 2 brand PNG renderer (lean, own-built).
GitHub connector push is UTF-8 only, so PNG binaries cannot be pushed by Muse.
Antigravity: run `python3 tools/render_brand_pngs.py` from repo root BEFORE building,
then commit the regenerated PNGs. SVG/vector assets are already pushed and are primary.
Requires Pillow."""
import pathlib
R = pathlib.Path(__file__).resolve().parent.parent
BARS = [(40,14),(48,22),(56,30),(64,18),(72,10)]
from PIL import Image, ImageDraw
def bez(p0,p1,p2,p3,n=24):
 return [tuple((1-t)**3*p0[i]+3*(1-t)**2*t*p1[i]+3*(1-t)*t*t*p2[i]+t**3*p3[i] for i in (0,1)) for t in [j/n for j in range(n+1)]]
def b_poly(s):
 # outer B outline sampled, coords in 120 space scaled by s
 pts=[(26,14),(68,14)]
 pts+=bez((68,14),(88,14),(100,24),(100,40))
 pts+=bez((100,40),(100,52),(94,60),(84,64))
 pts+=bez((84,64),(96,68),(104,78),(104,92))
 pts+=bez((104,92),(104,106),(92,112),(72,112))
 pts+=[(26,112)]
 return [(x*s,y*s) for x,y in pts]
def counter(x,y,w,h,s):
 # rounded-ish counter polygon
 pts=[(x,y),(x+w-8,y)]; pts+=bez((x+w-8,y),(x+w,y),(x+w+4,y+h/2),(x+w-2,y+h-4)); pts+=[(x+w-10,y+h),(x,y+h)]
 return [(a*s,b*s) for a,b in pts]
def render(size,bg=None,mono=None,pad=0.06):
 SS=4; N=size*SS; img=Image.new("RGBA",(N,N),(0,0,0,0)); d=ImageDraw.Draw(img)
 if bg: d.rounded_rectangle([0,0,N-1,N-1],radius=int(N*0.20),fill=bg)
 inner=N*(1-2*pad); s=inner/120; ox=oy=N*pad
 mask=Image.new("L",(N,N),0); md=ImageDraw.Draw(mask)
 md.polygon([(x+ox,y+oy) for x,y in b_poly(s)],fill=255)
 md.polygon([(x+ox,y+oy) for x,y in counter(46,32,30,20,s)],fill=0)
 md.polygon([(x+ox,y+oy) for x,y in counter(46,68,36,24,s)],fill=0)
 md.polygon([(76*s+ox,2*s+oy),(98*s+ox,2*s+oy),(122*s+ox,40*s+oy),(104*s+ox,48*s+oy),(84*s+ox,18*s+oy)],fill=0)  # diagonal slice
 if mono: fill=Image.new("RGBA",(N,N),mono)
 else:
  fill=Image.new("RGBA",(N,N)); px=fill.load(); c1=(10,186,122);c2=(24,107,255);c3=(255,90,42)
  for yy in range(N):
   for xx in range(0,N,4):
    t=max(0,min(1,((xx-ox)+(yy-oy))/(1.7*inner))); c=tuple(int((c1[i]+(c2[i]-c1[i])*t*2) if t<.5 else (c2[i]+(c3[i]-c2[i])*(t-.5)*2)) for i in range(3))+(255,)
    for k in range(4):
     if xx+k<N: px[xx+k,yy]=c
 img.paste(fill,(0,0),mask)
 d=ImageDraw.Draw(img); barfill=(4,25,21,255) if mono==(255,255,255,255) else (255,255,255,255)
 for x,h in BARS:
  d.rounded_rectangle([x*s+ox,(60-h/2)*s+oy,(x+5)*s+ox,(60+h/2)*s+oy],radius=2.5*s,fill=barfill)
 return img.resize((size,size),Image.LANCZOS)
def save(img,p): (R/p).parent.mkdir(parents=True,exist_ok=True); img.save(R/p)
save(render(1024),"web/brand/logo/baz_icon.png")
save(render(1024),"web/brand/logo/baz_master.png")
save(render(1024,mono=(255,255,255,255)),"web/brand/logo/baz_white.png")
save(render(1024,mono=(17,17,17,255)),"web/brand/logo/baz_black.png")
save(render(1024,bg=(4,25,21,255),pad=0.14),"web/brand/app-icon/baz_app_icon_navy.png")
save(render(1024,bg=(255,255,255,255),pad=0.14),"web/brand/app-icon/baz_app_icon_light.png")
save(render(192,bg=(4,25,21,255),pad=0.14),"android-app/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png")
save(render(48,bg=(4,25,21,255),pad=0.14),"web/brand/app-icon/baz_icon_48.png")
save(render(32,bg=(4,25,21,255),pad=0.14),"web/brand/app-icon/baz_icon_32.png")


print("brand PNGs regenerated")
