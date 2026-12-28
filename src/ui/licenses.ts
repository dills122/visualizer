import font from '../../node_modules/@fontsource-variable/archivo/LICENSE?raw';
import three from '../../node_modules/three/LICENSE?raw';
import avs from '../../licenses/avs.txt?raw';
import geiss from '../../licenses/geiss.txt?raw';
import milkdrop from '../../licenses/milkdrop.txt?raw';

/** Every license that asks for its text to travel with what is built on it. */
export const LICENSES = [
  { name: 'three.js', text: three.trim() },
  { name: 'Archivo', text: font.trim() },
  { name: 'MilkDrop', text: milkdrop.trim() },
  { name: 'Geiss', text: geiss.trim() },
  { name: 'Advanced Visualization Studio', text: avs.trim() },
];
