# Overnight design log (clinic token app)
- Dec 6 04:09 Apple-style layer (apple.css, motion.js): system type, frosted header, grouped cards, spring motion, press scale, page cross-fade, pointer-lit dot grid.
- OpenAI-style dot orb (orb.js): token page orb breathes, speeds up when you are near, turns green and expands on your turn.
- Flow: home is patient-first with sticky Book bar and "your token" shortcut; staff links moved to footer. Booking is 2 steps (doctor, then details). Reception/doctor: Call next is the big primary action.
- 04:12 Round 2 (from competitor pages + Reddit receptionist threads, QCare/TOKENN/Qminder pages): QR + printable 58mm slip at reception (walk-ins without phones), mobile optional for walk-ins, ETA as clock time, local alerts (vibrate + notification when 2 ahead / your turn), TV voice calls (hi/en) + orb pulse, wait chips on home, PWA manifest.
- 04:17 Round 3: post-visit 1-5 rating (shows in doctor/reception stats), larger-text toggle for elderly, privacy line (30-day deletion is the real keep_days rule), tests 27/27.
- 04:33 Round 4: patient "I'm at the clinic" button -> green "Here" pill on desk and doctor lists (fixes forgotten arrivals, a top receptionist complaint); doctor list marks "Up next"; reception search (name/token/mobile); QR render visually verified. Tests 28/28.
- 04:48 Round 5: doctor 'Up next' banner (shows if the next patient has checked in), desk shows how many are here; 58mm print slip visually verified (QR, token, room, footer all fit).
- 05:06 Round 6: reception 'Pause online booking' switch (from DoctorKhana-style OPD pain: overloaded days); patients see a notice on the booking page and the server refuses self-booking while paused; walk-ins at the desk unaffected. Tests 29/29.
