"""Paints the fox of this demo: python3 paint.py. Needs cairocffi. Any painting program does as well: the engine only sees
the pictures. fox.png is the whole fox. fox-body.png and fox-tail.png have what is behind its legs and head, so that there
is something when these move."""
import math, os, random
import cairocffi as cairo

HERE = os.path.dirname(os.path.abspath(__file__))
W, H = 1040, 700
INK, FUR, SHADE, PALE, DARK = (0.16, 0.09, 0.12), (0.90, 0.43, 0.16), (0.62, 0.22, 0.14), (0.98, 0.91, 0.79), (0.27, 0.15, 0.17)


def smooth(c, points, closed=True):
    """A soft line through all points. A point with a third value is a corner."""
    n = len(points)
    at = lambda i: points[i % n] if closed else points[max(0, min(n - 1, i))]
    c.move_to(*points[0][:2])
    for i in range(n if closed else n - 1):
        a, b, d, e = at(i - 1), at(i), at(i + 1), at(i + 2)
        k1, k2 = 0 if len(b) > 2 else 1 / 6, 0 if len(d) > 2 else 1 / 6
        c.curve_to(b[0] + (d[0] - a[0]) * k1, b[1] + (d[1] - a[1]) * k1, d[0] - (e[0] - b[0]) * k2, d[1] - (e[1] - b[1]) * k2, d[0], d[1])
    if closed:
        c.close_path()


def shape(c, points, color, inside=None, line=9):
    """A form with an ink line around it. inside paints on it, and stays within."""
    c.save()
    smooth(c, points)
    c.set_source_rgb(*INK); c.set_line_width(line); c.set_line_join(cairo.LINE_JOIN_ROUND); c.stroke_preserve()
    c.set_source_rgb(*color); c.fill_preserve(); c.clip()
    if inside:
        inside(c)
    c.restore()


def blot(c, points, color, alpha=1):
    smooth(c, points); c.set_source_rgba(*color, alpha); c.fill()


def fur(c, box, color, count, angle, long=26, alpha=0.35, seed=1):
    """Short brush strokes that lie in one direction."""
    r = random.Random(seed); x0, y0, x1, y1 = box
    c.set_line_cap(cairo.LINE_CAP_ROUND)
    for _ in range(count):
        x, y, t = r.uniform(x0, x1), r.uniform(y0, y1), angle + r.uniform(-0.35, 0.35)
        l = long * r.uniform(0.5, 1.2)
        c.set_source_rgba(*color, alpha * r.uniform(0.4, 1)); c.set_line_width(r.uniform(2, 5))
        c.move_to(x, y); c.curve_to(x + l * 0.4 * math.cos(t), y + l * 0.4 * math.sin(t) - 3, x + l * 0.7 * math.cos(t), y + l * 0.7 * math.sin(t), x + l * math.cos(t), y + l * math.sin(t) + 3); c.stroke()


def tail(c):
    def inside(c):
        blot(c, [(40, 470), (120, 400), (230, 420), (330, 440), (330, 520), (120, 520)], SHADE, 0.55)
        fur(c, (40, 250, 330, 480), SHADE, 120, 2.7, 34, 0.4, 2); fur(c, (60, 230, 330, 380), (1, 0.62, 0.3), 90, 2.7, 34, 0.5, 3)
        blot(c, [(20, 200), (150, 210), (128, 262), (150, 290), (112, 318), (124, 352), (86, 372), (20, 420)], PALE)
        fur(c, (30, 220, 120, 380), (0.8, 0.66, 0.55), 40, 2.4, 26, 0.5, 4)
    shape(c, [(355, 330), (300, 318), (235, 270), (170, 226), (92, 218), (52, 240, 1), (60, 300), (84, 372), (140, 430), (220, 446), (300, 420), (352, 392)], FUR, inside)


def trunk(c):
    def inside(c):
        blot(c, [(290, 430), (420, 402), (560, 420), (690, 380), (760, 420), (700, 520), (300, 520)], SHADE, 0.6)
        blot(c, [(600, 520), (640, 420), (700, 350), (770, 290), (800, 380), (740, 470)], PALE)
        fur(c, (300, 290, 740, 400), (1, 0.62, 0.3), 170, 2.95, 34, 0.45, 5); fur(c, (300, 370, 660, 460), SHADE, 130, 2.95, 34, 0.4, 6)
        fur(c, (640, 340, 780, 450), (0.8, 0.66, 0.55), 40, 2.1, 30, 0.5, 7)
    shape(c, [(318, 340), (380, 306), (480, 312), (580, 306), (660, 270), (720, 222), (790, 240), (800, 320), (770, 392), (716, 446), (640, 462), (560, 446), (470, 426), (400, 440), (330, 428), (300, 384)], FUR, inside)


def head(c):
    def ear(c):
        blot(c, [(748, 150, 1), (766, 96, 1), (796, 146, 1)], DARK)
    shape(c, [(806, 176, 1), (838, 78, 1), (872, 130), (876, 186, 1)], SHADE, None)
    def inside(c):
        blot(c, [(730, 330), (752, 262), (800, 250), (850, 262), (920, 262), (1010, 270), (990, 330), (840, 340)], PALE)
        fur(c, (730, 150, 860, 250), (1, 0.62, 0.3), 60, 2.8, 24, 0.5, 8); fur(c, (735, 250, 830, 320), (0.8, 0.66, 0.55), 26, 2.4, 24, 0.5, 9)
    shape(c, [(730, 200), (752, 160), (806, 146), (858, 168), (900, 214), (952, 242), (1000, 254), (1002, 280), (950, 298), (880, 306), (812, 322), (756, 340), (762, 312, 1), (728, 308), (740, 280, 1), (716, 256)], FUR, inside)
    shape(c, [(738, 178, 1), (746, 60, 1), (806, 150, 1), (780, 178)], FUR, ear)
    shape(c, [(980, 250), (1002, 246), (1014, 260), (1002, 276), (984, 272)], INK, None, 5)
    c.set_source_rgb(1, 0.86, 0.66); c.arc(1000, 256, 4, 0, 7); c.fill()
    blot(c, [(846, 214, 1), (866, 200), (892, 214), (902, 230, 1), (874, 232)], INK); c.set_source_rgb(1, 0.83, 0.32); c.arc(876, 217, 9, 0, 7); c.fill()
    c.set_source_rgb(*INK); c.rectangle(873, 208, 6, 18); c.fill(); c.set_source_rgb(1, 1, 1); c.arc(880, 212, 3, 0, 7); c.fill()
    smooth(c, [(990, 282), (950, 290), (900, 288), (868, 276)], False); c.set_line_width(5); c.set_source_rgb(*INK); c.stroke()


def front_leg(c):
    def inside(c):
        blot(c, [(620, 505), (740, 500), (740, 660), (600, 660)], DARK); fur(c, (630, 470, 730, 530), DARK, 50, 1.5, 34, 0.8, 10)
        fur(c, (640, 330, 740, 480), (1, 0.62, 0.3), 46, 1.7, 30, 0.5, 11); blot(c, [(636, 340), (660, 330), (668, 420), (656, 500), (636, 470)], SHADE, 0.5)
    shape(c, [(640, 350), (680, 318), (728, 332), (744, 380), (728, 440), (706, 490), (702, 560), (706, 604), (742, 620), (752, 642), (720, 652), (664, 650), (660, 620), (662, 560), (656, 490), (642, 420)], FUR, inside)


def hind_leg(c):
    def inside(c):
        blot(c, [(300, 530), (420, 520), (450, 670), (280, 670)], DARK); fur(c, (300, 495, 400, 555), DARK, 50, 1.6, 34, 0.8, 12)
        fur(c, (310, 330, 430, 480), (1, 0.62, 0.3), 60, 2.0, 30, 0.5, 13); blot(c, [(300, 360), (340, 420), (400, 470), (360, 520), (290, 470)], SHADE, 0.5)
    shape(c, [(306, 352), (350, 318), (412, 328), (446, 380), (436, 436), (396, 478), (360, 512), (344, 546), (356, 592), (364, 612), (400, 622), (412, 642), (380, 652), (322, 650), (318, 612), (304, 552), (312, 506), (330, 470), (306, 420)], FUR, inside)


def paint(name, *parts):
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H); c = cairo.Context(s)
    for part in parts:
        part(c)
    s.write_to_png(os.path.join(HERE, name))


paint('fox.png', tail, trunk, hind_leg, front_leg, head)
paint('fox-body.png', trunk)
paint('fox-tail.png', tail)
