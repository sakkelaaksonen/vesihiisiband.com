# Info page

Lets make a menu and some extra pages

## pages

### Menu

Add (i) button that goes to a page with band info.
info.html

## page content

simple document for now. No exessive animations, use juurikasvua-image as a slowly scrolling background. Choose font colors and possible background boxing accordingly.

### Band members

- Ville Pale - Guitar, vocals
- Sakari Laaksonen - Bass, Monotron , vocals
- Taoufiq Damir - Drums, Percussions, vocals

## Gear

### Guitars

- Gibson SG,
- Laney Iron Heart,
- big pedal board.
- Large and small cab are optional, DI/MIC-FOH optional.

### Bass

- Custom P-Bass
- 2 amps (or 1 to FOH is optional)
  -  Kustom 100W Combo, clean. DI-FOH optional.
  - TBD medium or large amp for backline, dirt. DI-FOH/MIC optional.
- medium pedal board

### Monotron

- synth + pedals / miniamp,
- DI-FOH/Mic required.

## Vocals

- 3 vocal mics

### Stage plan

-link to file (add placeholder.)

### Doomed cube (face 7)

A secret: the inside of the cube. Its walls show the doomed.html view.

#### Phase 1 (implement now)

**Entering**

- Keyboard: type `iddqd` anywhere on the cube page.
- Touch / mouse: tap the moon (the sphere on face 6) 6 times. Each tap
  makes the moon pulse, and each pulse is bigger than the one before;
  the sixth opens the inside. The taps count only if they come close
  together (~1.5s between taps); after a pause the count starts over.
- Not while a turn or the intro is running (wait for it to settle).

**The move: fly through the face**

- The camera pushes forward through the current front face; the face
  fades away as it passes, and the inside wall is waiting behind it.
  About 1s.
- Leaving plays the same move backwards: you back out through face 1,
  whichever face you came in through.
- Reduced motion: a plain crossfade instead.

**Inside**

- One wall, filling the screen: the doomed.html view (video, logo,
  starfield, grumbaum layer), built natively into index.html as a 7th
  face, styled in cube.css (doomed.html itself stays as it is).
- The video loads only on entering (none of it is fetched before) and
  pauses when leaving. Same sources as doomed.html: local ./video/ first,
  then the copy in object storage (VITE_VIDEO_URL).
- An (x) button, top right, in the cube's control style.
- Auto-rotation pauses inside, and resumes when you leave.
- Drag and arrow keys do nothing inside for now (they are for phase 2).

**Leaving**

- The (x) button, typing `iddqd` again, or Escape.

**No URL**

- It stays a secret: nothing in the address (no #7), and a reload always
  lands outside.

#### Phase 2 (do not implement yet)

- Turning inside: drag / arrow keys turn the cube from the inside, all
  six walls showing the doomed view.
- Alternative entry: the cube flips inside out (a half turn landing on
  the inside of the front wall), instead of flying through.
