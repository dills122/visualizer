/** Shared by the genre browser and Auto. These are preferences, never restrictions. */
export const GENRES = [
  'Pop & R&B', 'Hip-hop', 'Electronic', 'Rock & metal', 'Jazz & funk', 'Acoustic & folk', 'Classical', 'Ambient',
] as const;

export type Genre = typeof GENRES[number];
type Fit = { genres: readonly [Genre, Genre, Genre]; cue: string };

const [pop, hipHop, electronic, rock, jazz, acoustic, classical, ambient] = GENRES;
const fit = (first: Genre, second: Genre, third: Genre, cue: string): Fit => ({ genres: [first, second, third], cue });

/** Key by renderer name so display titles such as Helix can change freely. */
export const MUSIC_FIT: Readonly<Record<string, Fit>> = {
  swarm: fit(electronic, hipHop, rock, 'Breakdowns braid the cloud and drops spin it into a vortex.'),
  dahlia: fit(acoustic, pop, jazz, 'A moving bass line gently swings the petals.'),
  ink: fit(jazz, electronic, hipHop, 'Listen for bright cymbal taps against the flowing ink.'),
  ferro: fit(rock, hipHop, electronic, 'Bass shapes the spikes while bright instruments catch the surface.'),
  sand: fit(classical, acoustic, ambient, 'The balance between low and high notes reshapes the grain patterns.'),
  coral: fit(jazz, acoustic, ambient, 'Offbeat kicks and single notes seed new growth.'),
  lava: fit(ambient, pop, jazz, 'Sustained sounds slowly lift and separate the wax.'),
  soap: fit(pop, jazz, acoustic, 'Vocal lines and bright percussion play across the bubble film.'),
  blaze: fit(rock, hipHop, electronic, 'Kicks lift the fire and snares pull the flames into ribbons.'),
  plasma: fit(rock, electronic, pop, 'A high lead climbs the glass between drum hits.'),
  magma: fit(hipHop, rock, electronic, 'Deep bass lights the cracks and drops break the crust.'),
  frost: fit(classical, ambient, electronic, 'Long builds grow the crystal before a sudden break.'),
  mercury: fit(hipHop, jazz, electronic, 'Bass and drum attacks ripple through liquid metal.'),
  cascade: fit(pop, classical, electronic, 'A lead rises above the fountain as bass opens the outer jets.'),
  slime: fit(electronic, rock, hipHop, 'Kicks gather the trails and drops scatter them.'),
  silk: fit(acoustic, classical, ambient, 'The front ribbon follows a clear solo line.'),
  aurora: fit(ambient, classical, acoustic, 'Sustained harmonies move the curtains while high notes light the stars.'),
  warp: fit(electronic, hipHop, rock, 'A steady pulse drives the zoom beneath the live waveform.'),
  phosphor: fit(rock, electronic, hipHop, 'Percussion leaves bright trails that stretch between hits.'),
  scope: fit(jazz, electronic, acoustic, 'Stereo detail bends the net and a lead draws its own ridge.'),
  range: fit(acoustic, classical, rock, 'Plucked notes and chords leave separate ridges behind them.'),
  archive: fit(hipHop, electronic, pop, 'Kicks build towers, snares lift roofs and hats light the tips.'),
  readout: fit(hipHop, rock, pop, 'The meters separate bass hits from fast high percussion.'),
  magnet: fit(jazz, pop, electronic, 'Notes across the spectrum pull different particle clusters.'),
  ensemble: fit(classical, jazz, acoustic, 'Pitch and stereo position separate instruments on the stage.'),
  undertow: fit(ambient, pop, electronic, 'Long phrases turn the currents while a lead draws smoke inward.'),
  alembic: fit(pop, acoustic, jazz, 'Each vocal attack opens a flower and held notes keep it moving.'),
  lumen: fit(pop, electronic, classical, 'The lead bends the light sheets above the kick rhythm.'),
  rails: fit(electronic, rock, hipHop, 'The tune lays the track and the rhythm places gates along it.'),
  platter: fit(hipHop, pop, electronic, 'Kick waves move along the meters and snares lift the peaks.'),
  marionette: fit(pop, hipHop, jazz, 'The dancer steps and claps with the strength of the drums.'),
  flame: fit(ambient, classical, jazz, 'Slow changes in shape suit long musical phrases.'),
  julia: fit(classical, electronic, ambient, 'Recurring phrases blend the patterns at several scales.'),
  dive: fit(ambient, classical, acoustic, 'A clear melodic line guides the long inward zoom.'),
  fern: fit(acoustic, classical, ambient, 'Repeating musical patterns give the branches time to unfold.'),
  nest: fit(ambient, electronic, classical, 'Bright textures reveal fine detail inside larger forms.'),
  bulb: fit(rock, hipHop, electronic, 'Kick accents flex the surface over sustained bass.'),
  saturn: fit(hipHop, electronic, classical, 'Spaced kicks launch rings while notes raise surface ridges.'),
  temple: fit(electronic, rock, ambient, 'Low pulses illuminate the halls and kicks pick out nearby seams.'),
  passage: fit(electronic, hipHop, rock, 'A moving bass line sends light through the tunnel.'),
  marble: fit(jazz, acoustic, pop, 'Beats place paint and the tune guides the comb.'),
  gaze: fit(rock, electronic, pop, 'Changes of phrase and sudden drops drive the eyes.'),
  oils: fit(rock, jazz, ambient, 'Drums press the oil into new shapes between slow drifts.'),
  mandala: fit(acoustic, classical, ambient, 'Individual notes send ripples across slowly opening petal rings.'),
  meadow: fit(acoustic, pop, jazz, 'A walking bass line lifts the hills beneath the road.'),
  cortex: fit(electronic, ambient, rock, 'Repeating eight-beat patterns carry the layered shapes.'),
  facet: fit(electronic, hipHop, rock, 'Beats slide the tiles and drops curl the floor into a tunnel.'),
};
