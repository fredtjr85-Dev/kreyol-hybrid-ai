#!/usr/bin/env python3
"""BAZ Variant 2 brand PNG renderer (lean, own-built) — 2.5.1 redo closer to sheet.
Measured from brand sheet primary B: bbox 14..106 x 12..108 (120 space, wider/
flatter bottom, small corner radii), counter 34..73 x 32..54, slice
92,6-98,6-70,46-64,42 (~50deg, ends at counter tip), frozen waveform
5 bars heights 11/20/31/20/13 + trailing dot 7, width 4.5, center y=76.
Gradient diagonal stops #0ABA7A -> #0AB8A8 -> #2E7CC2 -> #E85A4A ->
#FF5A2A -> #FF4A1F so orange fills the whole lower bowl (sheet), blue is
confined to top-right/bottom-left band, teal holds top-left.
Antigravity: run `python3 tools/render_brand_pngs.py` BEFORE building 2.5.1,
commit regenerated PNGs. Fred must approve branding screenshots before build.
Requires Pillow."""
import pathlib
R = pathlib.Path(__file__).resolve().parent.parent
BARS = [(34.75,4.5,11),(43.75,4.5,20),(52.75,4.5,31),(61.75,4.5,20),(69.75,4.5,13),(77.75,4.5,7)]
CY = 76
from PIL import Image, ImageDraw
def bez(p0,p1,p2,p3,n=32):
 return [tuple((1-t)**3*p0[i]+3*(1-t)**2*t*p1[i]+3*(1-t)*t*t*p2[i]+t**3*p3[i] for i in (0,1)) for t in [j/n for j in range(n+1)]]
def outline():
 pts=[(28,12),(76,12)]
 pts+=bez((76,12),(90,12),(99,21),(99,35))
 pts+=bez((99,35),(99,47),(95,55),(89,60))
 pts+=bez((89,60),(99,64),(106,73),(106,85))
 pts+=bez((106,85),(106,98),(96,108),(80,108))
 pts+=[(28,108)]
 pts+=bez((28,108),(20,108),(14,102),(14,94))
 pts+=[(14,26)]
 pts+=bez((14,26),(14,18),(20,12),(28,12))
 return pts
def counter():
 pts=[(34,32),(62,32)]
 pts+=bez((62,32),(69,32),(73,37),(72,44))
 pts+=bez((72,44),(71,50),(66,54),(59,54))
 pts+=[(34,54)]
 return pts
SLICE=[(92,6),(98,6),(70,46),(64,42)]
STOPS=[(0.0,(10,186,122)),(0.34,(10,184,168)),(0.56,(46,124,194)),(0.76,(232,90,74)),(0.88,(255,90,42)),(1.0,(255,74,31))]
def _stop(d):
 for (d0,c0),(d1,c1) in zip(STOPS,STOPS[1:]):
  if d<=d1:
   f=0 if d1==d0 else (d-d0)/(d1-d0); f=f*f*(3-2*f)
   return tuple(int(c0[i]+(c1[i]-c0[i])*f) for i in range(3))
 return STOPS[-1][1]
def gradient(N,ox,oy,s):
 # diagonal (u+v)/2 stops matching SVG: teal TL, blue TR/BL band, orange BR bowl
 M=256; g=Image.new("RGB",(M,M)); px=g.load()
 for yy in range(M):
  v=max(0,min(1,((yy/M*N-oy)/s-12)/96))
  for xx in range(M):
   u=max(0,min(1,((xx/M*N-ox)/s-14)/92))
   px[xx,yy]=_stop((u+v)/2)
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
 print("brand PNGs regenerated (2.5.1 redo closer to sheet)")
