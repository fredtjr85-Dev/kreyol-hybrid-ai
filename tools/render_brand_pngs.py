#!/usr/bin/env python3
"""BAZ Variant 2 brand PNG renderer (lean, own-built) — 2.5.1 hand-traced geometry.
Traced from brand sheet: B bbox 16..104 x 10..112 (120 space), counter
37..73 x 30..51, diagonal slice 88,0-94,0-72,42-67,38, frozen waveform
5 bars heights 10/17/28/18/13 + trailing dot 6, center y=73.
Gradient #0ABA7A -> #186BFF -> #FF5A2A diagonal (bilinear corners).
Antigravity: run `python3 tools/render_brand_pngs.py` BEFORE building 2.5.1,
commit regenerated PNGs. Fred must approve branding screenshots before build.
Requires Pillow."""
import pathlib
R = pathlib.Path(__file__).resolve().parent.parent
BARS = [(35,5,10),(43,5,17),(51,6,28),(60,5,18),(68,5,13),(76,4,6)]
CY = 73
from PIL import Image, ImageDraw
def bez(p0,p1,p2,p3,n=32):
 return [tuple((1-t)**3*p0[i]+3*(1-t)**2*t*p1[i]+3*(1-t)*t*t*p2[i]+t**3*p3[i] for i in (0,1)) for t in [j/n for j in range(n+1)]]
def outline():
 pts=[(30,10),(70,10)]
 pts+=bez((70,10),(88,10),(98,20),(98,36))
 pts+=bez((98,36),(98,50),(95,59),(90,64))
 pts+=bez((90,64),(98,68),(105,78),(104,90))
 pts+=bez((104,90),(103,104),(92,112),(76,112))
 pts+=[(30,112)]
 pts+=bez((30,112),(22,112),(16,106),(16,98))
 pts+=[(16,24)]
 pts+=bez((16,24),(16,16),(22,10),(30,10))
 return pts
def counter():
 pts=[(37,30),(61,30)]
 pts+=bez((61,30),(68,30),(73,37),(73,43))
 pts+=bez((73,43),(73,48),(69,51),(63,51))
 pts+=[(37,51)]
 return pts
SLICE=[(88,0),(94,0),(72,42),(67,38)]
def gradient(N,ox,oy,s):
 # bilinear corners TL teal / TR blue / BL blue / BR orange, small then upscale
 M=256; g=Image.new("RGB",(M,M)); px=g.load()
 TL=(10,186,122);TR=(24,107,255);BL=(24,107,255);BR=(255,90,42)
 for yy in range(M):
  v=max(0,min(1,((yy/M*N-oy)/s-10)/102))**1.05
  for xx in range(M):
   u=max(0,min(1,((xx/M*N-ox)/s-16)/88))
   px[xx,yy]=tuple(int((TL[i]*(1-u)+TR[i]*u)*(1-v)+(BL[i]*(1-u)+BR[i]*u)*v) for i in range(3))
 return g.resize((N,N),Image.BILINEAR).convert("RGBA")
def render(size,bg=None,mono=None,pad=0.04):
 SS=4; N=size*SS; img=Image.new("RGBA",(N,N),(0,0,0,0)); d=ImageDraw.Draw(img)
 if bg: d.rounded_rectangle([0,0,N-1,N-1],radius=int(N*0.20),fill=bg)
 inner=N*(1-2*pad); s=inner/120; ox=oy=N*pad
 mask=Image.new("L",(N,N),0); md=ImageDraw.Draw(mask)
 md.polygon([(x*s+ox,y*s+oy) for x,y in outline()],fill=255)
 md.polygon([(x*s+ox,y*s+oy) for x,y in counter()],fill=0)
 md.polygon([(x*s+ox,y*s+oy) for x,y in SLICE],fill=0)
 fill=Image.new("RGBA",(N,N),mono) if mono else gradient(N,ox,oy,s)
 img.paste(fill,(0,0),mask)
 d=ImageDraw.Draw(img); barfill=(4,25,21,255) if mono==(255,255,255,255) else (255,255,255,255)
 for x,w,h in BARS:
  d.rounded_rectangle([x*s+ox,(CY-h/2)*s+oy,(x+w)*s+ox,(CY+h/2)*s+oy],radius=w*s/2,fill=barfill)
 return img.resize((size,size),Image.LANCZOS)
def save(img,p): (R/p).parent.mkdir(parents=True,exist_ok=True); img.save(R/p)
if __name__=="__main__":
 save(render(1024),"web/brand/logo/baz_icon.png")
 save(render(1024),"web/brand/logo/baz_master.png")
 save(render(1024,mono=(255,255,255,255)),"web/brand/logo/baz_white.png")
 save(render(1024,mono=(17,17,17,255)),"web/brand/logo/baz_black.png")
 save(render(1024,bg=(4,25,21,255),pad=0.14),"web/brand/app-icon/baz_app_icon_navy.png")
 save(render(1024,bg=(255,255,255,255),pad=0.14),"web/brand/app-icon/baz_app_icon_light.png")
 save(render(192,bg=(4,25,21,255),pad=0.14),"android-app/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png")
 save(render(48,bg=(4,25,21,255),pad=0.14),"web/brand/app-icon/baz_icon_48.png")
 save(render(32,bg=(4,25,21,255),pad=0.14),"web/brand/app-icon/baz_icon_32.png")
 print("brand PNGs regenerated (2.5.1 traced)")
