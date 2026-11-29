"""One front-view chest per rank, in the rank's colours. Detail grows with the rank:
bronze is a plain banded box; each rank up adds rivets, a base and feet, framed panels, pillars, a jewel,
scrollwork, lid ornaments, and finally the shield lock (obsidian and legendary)."""
import json
G = lambda *s: "".join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in s)
# metal: highlight, light, mid, dark, ink   panel: light, dark   jewel
RANKS = {
    "bronze":    (("#ffe6c8", "#e0a060", "#a8622a", "#6e3a14", "#3e200a"), ("#8a5a32", "#5e3a1e"), None, 1),
    "silver":    (("#ffffff", "#dde3ea", "#9aa6b4", "#5e6a78", "#2e3640"), ("#5a6678", "#2e3644"), None, 2),
    "gold":      (("#fff6c8", "#f2c14a", "#c8860a", "#9a6408", "#4a2e00"), ("#7a4426", "#4a2614"), None, 3),
    "platinum":  (("#ffffff", "#e8f2f6", "#aac0ca", "#6e8692", "#33454e"), ("#3e5a6a", "#1e3240"), None, 4),
    "emerald":   (("#fff6c8", "#f2c14a", "#c8860a", "#9a6408", "#4a2e00"), ("#1e7a52", "#0a3a24"), "#2ee08a", 5),
    "sapphire":  (("#ffffff", "#dde3ea", "#9aa6b4", "#5e6a78", "#2e3640"), ("#2a5ab0", "#0e2a64"), "#3a8aff", 6),
    "ruby":      (("#fff6c8", "#f2c14a", "#c8860a", "#9a6408", "#4a2e00"), ("#a01e34", "#540a18"), "#ff3a5a", 7),
    "diamond":   (("#ffffff", "#e6f8ff", "#9fd8f2", "#4a9ac0", "#1e4a66"), ("#2a6a96", "#0e3452"), "#e6fbff", 8),
    "obsidian":  (("#efe6ff", "#b8a6e8", "#6e5aa8", "#3a2c66", "#140e26"), ("#2a2238", "#0a0812"), "#b06aff", 9),
    "legendary": (("#fff6c8", "#f2c14a", "#c8860a", "#9a6408", "#4a2e00"), ("#5a4a30", "#2e2618"), None, 10),
}
L, R, T, B = 34, 186, 104, 172
LIDP = "M30 106 V78 Q30 48 66 46 H154 Q190 48 190 78 V106"

def build(rank):
    (hi, lt, md, dk, ink), (pl, pd), jewel, lv = RANKS[rank]
    p = f"oc{rank[:3]}-"
    u = lambda n: f"url(#{p}{n})"
    defs = (f'<linearGradient id="{p}gv" x1="0" y1="0" x2="0" y2="1">{G((0,hi),(.18,lt),(.45,dk),(.62,md),(.82,lt),(1,ink))}</linearGradient>'
            f'<linearGradient id="{p}gh" x1="0" y1="0" x2="1" y2="0">{G((0,ink),(.25,md),(.42,hi),(.6,md),(1,ink))}</linearGradient>'
            f'<linearGradient id="{p}gd" x1="0" y1="0" x2="1" y2="1">{G((0,lt),(.35,md),(.7,dk),(1,md))}</linearGradient>'
            f'<radialGradient id="{p}gr" cx=".35" cy=".3" r=".8">{G((0,"#ffffff"),(.3,lt),(.75,dk),(1,ink))}</radialGradient>'
            f'<linearGradient id="{p}dk" x1="0" y1="0" x2="1" y2="1">{G((0,pl),(.5,pd),(1,pl))}</linearGradient>'
            f'<linearGradient id="{p}lid" x1="0" y1="1" x2="0" y2="0">{G((0,pd),(.6,pl),(.88,pl),(1,pd))}</linearGradient>'
            f'<radialGradient id="{p}glow" cx=".5" cy=".9" r=".7">{G((0,"#ffffff"),(.4,lt),(1,pd))}</radialGradient>'
            f'<clipPath id="{p}clip"><path d="{LIDP}Z"/></clipPath>')

    def scroll(x, y, s=1.0, fx=1, fy=1, w=2.0):
        k = lambda a, b: f"{x + a*s*fx:.1f} {y + b*s*fy:.1f}"
        return (f'<path d="M{k(0,0)} C{k(8,-14)} {k(24,-16)} {k(28,-4)} C{k(31,6)} {k(20,10)} {k(17,3)} C{k(15,-2)} {k(21,-4)} {k(22,0)}" fill="none" stroke="{u("gv")}" stroke-width="{w}" stroke-linecap="round"/>'
                f'<path d="M{k(0,0)} C{k(-6,10)} {k(-20,14)} {k(-24,4)} C{k(-26,-3)} {k(-18,-6)} {k(-15,-1)}" fill="none" stroke="{u("gv")}" stroke-width="{w*.85:.2f}" stroke-linecap="round"/>'
                f'<path d="M{k(6,-6)} q{4*s*fx:.1f} {-10*s*fy:.1f} {12*s*fx:.1f} {-12*s*fy:.1f} q{-2*s*fx:.1f} {8*s*fy:.1f} {-12*s*fx:.1f} {12*s*fy:.1f}z" fill="{u("gv")}"/>')

    def ornament(cx, cy, s):
        o = scroll(cx+4*s, cy-6*s, s, 1, 1) + scroll(cx-4*s, cy-6*s, s, -1, 1) + scroll(cx+4*s, cy+6*s, s, 1, -1) + scroll(cx-4*s, cy+6*s, s, -1, -1)
        o += f'<circle cx="{cx}" cy="{cy}" r="{6*s:.1f}" fill="{u("gr")}" stroke="{ink}" stroke-width=".7"/>'
        o += f'<circle cx="{cx}" cy="{cy}" r="{2.6*s:.1f}" fill="{jewel or hi}"/>'
        for d in (-1, 1):
            o += f'<path d="M{cx} {cy+d*11*s:.1f} l{-5*s:.1f} {d*8*s:.1f} q{5*s:.1f} {d*3*s:.1f} {5*s:.1f} {d*13*s:.1f} q0 {-d*10*s:.1f} {5*s:.1f} {-d*13*s:.1f}z" fill="{u("gv")}" stroke="{ink}" stroke-width=".5"/>'
        return o

    def pillar(x, y, w, h):
        s = f'<rect x="{x}" y="{y+7}" width="{w}" height="{h-14}" fill="{u("gh")}" stroke="{ink}" stroke-width=".8"/>'
        for i in (1, 2, 3):
            fx = x + w*i/4
            s += f'<line x1="{fx:.1f}" y1="{y+10}" x2="{fx:.1f}" y2="{y+h-10}" stroke="{dk}" stroke-width="1" opacity=".8"/><line x1="{fx+1:.1f}" y1="{y+10}" x2="{fx+1:.1f}" y2="{y+h-10}" stroke="{hi}" stroke-width=".6" opacity=".7"/>'
        for yy in (y, y+h-8):
            s += f'<rect x="{x-3}" y="{yy}" width="{w+6}" height="8" rx="2" fill="{u("gv")}" stroke="{ink}" stroke-width=".8"/>'
        s += f'<circle cx="{x+w/2}" cy="{y+h/2}" r="{w/2.5:.1f}" fill="{u("gr")}" stroke="{ink}" stroke-width=".8"/>'
        if jewel and lv >= 8:
            s += f'<circle cx="{x+w/2}" cy="{y+h/2}" r="{w/5:.1f}" fill="{jewel}"/>'
        return s

    def foot(cx, cy, r=9, fancy=True):
        out = f'<circle cx="{cx}" cy="{cy+2}" r="{r}" fill="{u("gr")}" stroke="{ink}" stroke-width=".9"/>'
        if fancy:
            out = f'<path d="M{cx-r-3} {cy-5} q{r+3} -9 {2*r+6} 0z" fill="{u("gv")}" stroke="{ink}" stroke-width=".8"/>' + out
            out += "".join(f'<path d="M{cx+a} {cy+2-r+2} q{a*.3} {r} 0 {2*r-4}" stroke="{dk}" stroke-width="1" fill="none" opacity=".7"/>' for a in (-4, 0, 4))
        return out

    # ---------- the box
    box = '<ellipse cx="110" cy="194" rx="92" ry="7" fill="#000" opacity=".3"/>'
    if lv >= 3:  # base and feet
        box += f'<rect x="{L-8}" y="{B}" width="{R-L+16}" height="10" rx="2" fill="{u("gv")}" stroke="{ink}" stroke-width=".9"/>'
        box += foot(L, B+15, 9, lv >= 6) + foot(R, B+15, 9, lv >= 6) + (foot(110, B+16, 7, lv >= 6) if lv >= 7 else "")
    box += f'<rect x="{L}" y="{T}" width="{R-L}" height="{B-T + (0 if lv >= 3 else 10)}" fill="{u("dk")}" stroke="{ink}" stroke-width=".9"/>'
    if lv <= 2:  # plank lines on the plain box
        box += "".join(f'<line x1="{L}" y1="{y}" x2="{R}" y2="{y}" stroke="{pd}" stroke-width="2" opacity=".7"/>' for y in (128, 152))
    if lv >= 4:  # framed panels
        for a, b in ((L+18, 98), (122, R-18)):
            box += f'<rect x="{a}" y="{T+14}" width="{b-a}" height="{B-T-26}" rx="4" fill="none" stroke="{u("gv")}" stroke-width="2.6"/>'
            if lv >= 9:
                box += f'<rect x="{a+4}" y="{T+18}" width="{b-a-8}" height="{B-T-34}" rx="3" fill="none" stroke="{md}" stroke-width=".7" opacity=".6"/>'
            if lv >= 7:
                box += ornament((a+b)/2, (T+B)/2 + 5, .72)
            elif lv >= 5:
                box += f'<circle cx="{(a+b)/2}" cy="{(T+B)/2+5}" r="6" fill="{u("gr")}" stroke="{ink}" stroke-width=".8"/>' + (f'<circle cx="{(a+b)/2}" cy="{(T+B)/2+5}" r="2.6" fill="{jewel}"/>' if jewel else "")
    bot = B + (0 if lv >= 3 else 10)
    box += f'<rect x="{L}" y="{T}" width="{R-L}" height="9" fill="{u("gv")}" stroke="{ink}" stroke-width=".8"/>'
    box += f'<rect x="{L}" y="{bot-8}" width="{R-L}" height="8" fill="{u("gv")}" stroke="{ink}" stroke-width=".8"/>'
    if lv < 5:  # corner straps instead of pillars
        for x in (L, R-14):
            box += f'<rect x="{x}" y="{T}" width="14" height="{bot-T}" fill="{u("gh")}" stroke="{ink}" stroke-width=".8"/>'
    if lv >= 2:
        box += "".join(f'<circle cx="{x}" cy="{T+4.5}" r="1.3" fill="{hi}" stroke="{dk}" stroke-width=".4"/>' for x in range(L+8, R-4, 11))
        if lv < 5:
            box += "".join(f'<circle cx="{x+7}" cy="{y}" r="1.6" fill="{hi}" stroke="{dk}" stroke-width=".5"/>' for x in (L, R-14) for y in (120, 140, 160))
    if lv >= 5:
        box += f'<g>{pillar(L-5, T-2, 15, bot-T+4)}{pillar(R-10, T-2, 15, bot-T+4)}</g>'

    # ---------- the closed lid
    lid = f'<path d="{LIDP}Z" fill="{u("lid")}" stroke="{ink}" stroke-width=".9"/><g clip-path="url(#{p}clip)">'
    for x in ((30, 102, 174) if lv >= 2 else (30, 174)):
        lid += f'<rect x="{x}" y="40" width="16" height="70" fill="{u("gh")}" stroke="{ink}" stroke-width=".8"/><line x1="{x+8}" y1="44" x2="{x+8}" y2="104" stroke="{hi}" stroke-width="1.2" opacity=".6"/>'
        if lv >= 6:
            lid += "".join(f'<circle cx="{x+8}" cy="{y}" r="1.6" fill="{hi}" stroke="{dk}" stroke-width=".5"/>' for y in (58, 74, 90))
    lid += f'<path d="M30 60 Q110 38 190 60" stroke="{hi}" stroke-width="2" fill="none" opacity=".3"/></g>'
    if lv >= 4:
        lid += f'<path d="{LIDP}" fill="none" stroke="{u("gd")}" stroke-width="3"/>'
    if lv >= 8:
        lid += ornament(74, 78, .62) + ornament(146, 78, .62)
    lid += f'<rect x="26" y="98" width="168" height="10" rx="3" fill="{u("gv")}" stroke="{ink}" stroke-width=".9"/>'

    # ---------- the lock
    cx = 110
    lock = f'<path d="M{cx-9} 80 h18 v34 l-9 6 l-9 -6z" fill="{u("gh")}" stroke="{ink}" stroke-width=".9"/>' if lv >= 2 else ""
    if lv >= 9:
        lock += f'<path d="M{cx-18} 112 q18 -10 36 0 v30 q0 16 -18 24 q-18 -8 -18 -24z" fill="{u("gv")}" stroke="{ink}" stroke-width="1"/>'
        lock += f'<path d="M{cx-13} 117 q13 -6 26 0 v24 q0 12 -13 18 q-13 -6 -13 -18z" fill="none" stroke="{dk}" stroke-width=".8" opacity=".8"/>'
        lock += scroll(cx+2, 126, .3, 1, 1, 1.3) + scroll(cx-2, 126, .3, -1, 1, 1.3)
        lock += f'<circle cx="{cx}" cy="139" r="3.8" fill="#120c06"/><path d="M{cx-2} 140 h4 l1.4 9 h-6.8z" fill="#120c06"/>'
        lock += f'<circle cx="{cx}" cy="150" r="3" fill="{jewel or u("gr")}" stroke="{ink}" stroke-width=".6"/>'
    else:
        w, h = (30, 34) if lv >= 4 else (26, 30)
        lock += f'<rect x="{cx-w/2}" y="110" width="{w}" height="{h}" rx="{6 if lv >= 4 else 4}" fill="{u("gv")}" stroke="{ink}" stroke-width="1"/>'
        if lv >= 6 and jewel:
            lock += f'<path d="M{cx} 113 l4 4 l-4 4 l-4 -4z" fill="{jewel}" stroke="{ink}" stroke-width=".5"/>'
        lock += f'<circle cx="{cx}" cy="{126 if lv >= 6 else 123}" r="3.6" fill="#120c06"/><path d="M{cx-2} {127 if lv >= 6 else 124} h4 l1.4 8 h-6.8z" fill="#120c06"/>'
    lock += '<path class="fc-spark" d="M124 116 L125.2 119 L128 120 L125.2 121 L124 124 L122.8 121 L120 120 L122.8 119 Z" fill="#fff"/>'

    # ---------- open: the lid up behind, glow, the app's gems heaped
    back = (f'<path d="M30 106 V40 Q30 14 66 12 H154 Q190 14 190 40 V106Z" fill="{u("lid")}" stroke="{ink}" stroke-width=".9"/>'
            f'<path d="M38 106 V44 Q38 22 68 20 H152 Q182 22 182 44 V106Z" fill="{pd}"/><path d="M38 106 V44 Q38 22 68 20 H152 Q182 22 182 44 V106Z" fill="#000" opacity=".45"/>'
            f'<path d="M30 106 V40 Q30 14 66 12 H154 Q190 14 190 40 V106" fill="none" stroke="{u("gd")}" stroke-width="4"/>'
            f'<ellipse cx="110" cy="104" rx="72" ry="34" fill="{u("glow")}" opacity=".85"/><g class="fc-gems">')
    PAL = (("#38b0ff", "#d8f2ff", "#1a7fd6"), ("#56c2ff", "#e6f8ff", "#2a92e0"), ("#2c9cf5", "#cdeaff", "#1570c8"))
    n = 0
    for y, count in ((52, 1), (62, 3), (72, 5), (82, 7), (93, 9)):
        span = (count - 1) * 13.5
        for i in range(count):
            x = 110 - span/2 + i*13.5 + (0 if count == 1 else (3 if (y // 10) % 2 else -3))
            body, shine, edge = PAL[n % 3]; sc = .62
            back += (f'<g transform="translate({x-20*sc:.1f} {y-18*sc:.1f}) scale({sc}) rotate({(-14, 8, -4, 12, 0)[n % 5]} 20 18)">'
                     f'<path d="M20 3 L33 10.5 L33 25.5 L20 33 L7 25.5 L7 10.5 Z" fill="{body}" stroke="{body}" stroke-width="5" stroke-linejoin="round"/>'
                     f'<path d="M33 10.5 L33 25.5 L20 33 L20 18 Z" fill="{edge}" opacity=".25"/>'
                     f'<path d="M11.5 12.5 L18 8.8 Q19.6 8 19.4 9.8 L18.6 12.6 Q18.3 13.6 17.3 14 L12.6 16 Q11 16.6 11 15 Z" fill="{shine}" opacity=".9"/></g>')
            n += 1
    back += '<path d="M101 44 l1.4 3.6 l3.6 1.4 l-3.6 1.4 l-1.4 3.6 l-1.4 -3.6 l-3.6 -1.4 l3.6 -1.4z" fill="#fff"/></g>'
    back += f'<rect x="26" y="98" width="168" height="10" rx="3" fill="{u("gv")}" stroke="{ink}" stroke-width=".9"/>'
    return {"defs": defs, "back": back, "box": box, "lid": lid, "lock": lock}

def svg(parts, open_, w=220):
    inner = f'<defs>{parts["defs"]}</defs>' + (parts["back"] if open_ else "") + parts["box"] + ("" if open_ else parts["lid"] + parts["lock"])
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 200" width="{w}" height="{w*200//220}">{inner}</svg>'

if __name__ == "__main__":
    import subprocess
    from PIL import Image, ImageDraw, ImageFont
    allp = {r: build(r) for r in RANKS}
    json.dump(allp, open("rank_parts.json", "w"))
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
    cols, cw, ch = 5, 300, 330
    sheet = Image.new("RGB", (cols*cw, 2*ch), "#f6f1e6"); d = ImageDraw.Draw(sheet)
    for i, r in enumerate(RANKS):
        for j, op in enumerate((False, True)):
            open(f"/tmp/r.svg", "w").write(svg(allp[r], op, 260 if not op else 120))
            subprocess.run(["rsvg-convert", "/tmp/r.svg", "-o", "/tmp/r.png"], check=True)
            im = Image.open("/tmp/r.png").convert("RGBA")
            x0, y0 = (i % cols)*cw, (i // cols)*ch
            sheet.paste(im, (x0 + (20 if not op else 176), y0 + (40 if not op else 196)), im)
        d.text(((i % cols)*cw + 20, (i // cols)*ch + 8), f"{i+1}. {r.title()}", fill="#3a2a10", font=font)
    sheet.save("ranks_preview.png")
