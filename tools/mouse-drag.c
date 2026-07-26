// Posts real mouse events at a pace we control.
//
// cliclick is fine for one-off clicks, but it spends ~100ms inside every command
// (measured: identical with -w 0 and -w 6, and with any -e), so a 60-point drag
// takes six seconds and looks like it is wading through mud. This reads a tiny
// script from stdin and posts the same CGEvents with the timing we ask for.
//
//   build: clang -O2 -framework ApplicationServices -o mouse-drag mouse-drag.c
//   script (one command per line):
//     p X Y      move the pointer (no button)
//     d X Y      left button down at X,Y
//     m X Y      drag to X,Y (left button held)
//     u          left button up, where the pointer is
//     w MS       sleep
//   every command may be followed by an optional per-step sleep in ms:
//     m X Y 4
#include <ApplicationServices/ApplicationServices.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

static CGPoint cur = { 0, 0 };

static void post(CGEventType type, CGPoint p, CGMouseButton btn) {
  CGEventRef e = CGEventCreateMouseEvent(NULL, type, p, btn);
  if (!e) return;
  CGEventSetIntegerValueField(e, kCGMouseEventClickState, 1);
  CGEventPost(kCGHIDEventTap, e);
  CFRelease(e);
  cur = p;
}

int main(void) {
  char line[256];
  while (fgets(line, sizeof line, stdin)) {
    char c = 0; double x = 0, y = 0, ms = 0;
    int n = sscanf(line, " %c %lf %lf %lf", &c, &x, &y, &ms);
    if (n < 1) continue;
    switch (c) {
      case 'p': post(kCGEventMouseMoved, CGPointMake(x, y), kCGMouseButtonLeft); break;
      case 'd': post(kCGEventLeftMouseDown, CGPointMake(x, y), kCGMouseButtonLeft); break;
      case 'm': post(kCGEventLeftMouseDragged, CGPointMake(x, y), kCGMouseButtonLeft); break;
      case 'u': post(kCGEventLeftMouseUp, cur, kCGMouseButtonLeft); break;
      case 'w': ms = x; break;                 // "w MS"
      default: continue;
    }
    if (ms > 0) usleep((useconds_t)(ms * 1000));
  }
  fflush(stdout);
  return 0;
}
