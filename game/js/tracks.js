/* Racetrack tracks. Each is a closed centerline through control points [x, y, halfWidth?]
   in grid cells, listed in driving order; the start/finish line is at the first point.
   hazards: at = fraction of the lap, off = cells left(-)/right(+) of the centerline. */
(function (RT) {
  'use strict';

  function ellipse(cx, cy, rx, ry, n) {
    const pts = [];
    for (let k = 0; k < n; k++) {
      const a = Math.PI / 2 - 2 * Math.PI * k / n;
      pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
    }
    return pts;
  }

  RT.TRACKS = [
    {
      id: 'oval', name: 'Oval', level: 'Easy', theme: 'grass', w: 52, h: 32, hw: 3,
      blurb: 'The classic. Learn to brake before the bends.',
      pts: ellipse(26, 16, 20, 11, 16),
      hazards: [{ at: 0.25, off: 0, type: 'oil' }, { at: 0.5, off: -1, type: 'boost', r: 1 }, { at: 0.75, off: 1, type: 'oil' }]
    },
    {
      id: 'bean', name: 'Kidney Bean', level: 'Easy', theme: 'grass', w: 52, h: 32, hw: 3,
      blurb: 'An oval with a dent. The top is trickier than it looks.',
      pts: [[26, 27], [38, 27], [46, 22], [46, 12], [42, 5], [35, 5], [30, 10], [22, 10], [17, 5], [10, 5], [6, 12], [6, 22], [14, 27]],
      hazards: [{ at: 0.33, off: 0, type: 'oil' }, { at: 0.5, off: 0, type: 'boost', r: 1 }, { at: 0.8, off: 0, type: 'oil' }]
    },
    {
      id: 'leman', name: 'Lac Léman', level: 'Medium', theme: 'lake', w: 52, h: 32, hw: 2.8,
      blurb: 'Round the lake from Geneva to Montreux and back.',
      pts: [[30, 22.5], [20, 24], [11, 25.5], [5.5, 21], [8, 14], [15, 8.5], [26, 5.5], [37, 6.5], [45, 11], [47.5, 18], [44, 24], [38, 23]],
      hazards: [{ at: 0.2, off: 0, type: 'boost', r: 1 }, { at: 0.45, off: 1, type: 'oil' }, { at: 0.7, off: -1, type: 'oil' }]
    },
    {
      id: 'city', name: 'City Blocks', level: 'Medium', theme: 'city', w: 52, h: 32, hw: 2.6,
      blurb: 'Right angles everywhere. Slow in, fast out.',
      pts: [[22, 27], [40, 27], [45, 26.5], [46.5, 22], [46.5, 9], [45, 5], [40, 4], [35, 4], [32, 6], [32, 13], [30, 16], [22, 16], [20, 13], [20, 7], [18, 4], [10, 4], [6.5, 6], [6, 22], [8, 26.5], [12, 27]],
      hazards: [{ at: 0.12, off: 0, type: 'boost', r: 1 }, { at: 0.48, off: 0, type: 'oil' }, { at: 0.85, off: 0, type: 'oil' }]
    },
    {
      id: 'gp', name: 'Grand Prix', level: 'Hard', theme: 'grass', w: 52, h: 32, hw: 2.6,
      blurb: 'Long straights, a chicane and a sneaky dip in the middle.',
      pts: [[18, 28], [32, 28], [37, 26], [42, 28], [47, 26], [48, 19], [44, 15], [46, 10], [43, 5], [37, 4], [33, 6.5], [30, 13], [22, 13], [19, 6.5], [14, 4], [7, 5], [4, 11], [9, 17], [6, 23], [9, 28]],
      hazards: [{ at: 0.08, off: 0, type: 'boost', r: 1 }, { at: 0.3, off: 0, type: 'oil' }, { at: 0.62, off: 0, type: 'oil' }, { at: 0.9, off: 0, type: 'boost', r: 1 }]
    },
    {
      id: 'alps', name: 'Alpine Pass', level: 'Hard', theme: 'snow', w: 52, h: 32, hw: 2.3,
      blurb: 'Three hairpins up the mountain, then a dash down the other side.',
      pts: [[16, 27], [40, 27], [46, 26], [47.5, 23], [44, 20], [31, 20], [26.5, 18.5], [26.5, 14.5], [31, 13], [42, 13], [46.5, 11.5], [46, 7], [41, 5.5], [13, 5.5], [7, 7.5], [5.5, 13], [5.5, 22], [8.5, 27]],
      hazards: [{ at: 0.1, off: 0, type: 'boost', r: 1 }, { at: 0.42, off: 0, type: 'oil' }, { at: 0.66, off: 0, type: 'oil' }, { at: 0.82, off: 0, type: 'boost', r: 1 }]
    }
  ];
})(globalThis.RT || (globalThis.RT = {}));
