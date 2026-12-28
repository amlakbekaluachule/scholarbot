/**
 * Shared fixture documents for the retrieval/grounded/analytics tests.
 * Each document is written so the correct passage for a known question is
 * unambiguous — that is what lets the tests assert on ranking, not vibes.
 */

export const BIOLOGY = [
  '# Photosynthesis',
  'Photosynthesis is the process by which plants convert sunlight, water, and carbon dioxide into oxygen and glucose. The light-dependent reactions take place in the thylakoid membranes of chloroplasts. Chlorophyll, the green pigment in chloroplasts, absorbs light most strongly in the blue and red parts of the spectrum.',
  '',
  '# Cellular Respiration',
  'Cellular respiration breaks down glucose to release energy in the form of ATP. Glycolysis occurs in the cytoplasm and splits glucose into two molecules of pyruvate. The Krebs cycle takes place in the mitochondria and produces carbon dioxide and energy carriers.',
].join('\n')

export const HISTORY = [
  '# Causes of the First World War',
  'The alliance system divided Europe into two rival blocs, the Triple Entente and the Triple Alliance. Militarism and imperial rivalry raised tensions between the great powers for decades. The assassination of Archduke Franz Ferdinand in Sarajevo in June 1914 triggered the July Crisis that led to war.',
].join('\n')
