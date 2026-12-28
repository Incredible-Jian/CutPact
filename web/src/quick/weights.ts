// No network addresses, releases or paths are accepted from a file or from the URL hash.
export const VISION = [
  ['ort-wasm-simd-threaded.wasm', 14848852, '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d'],
  ['det-v4.bin', 4745517, 'd2a7720d45a54257208b1e13e36a8479894cb74155a5efe29462512d42f49da9'],
  ['rec-v4.bin', 10857958, '48fc40f24f6d2a207a2b1091d3437eb3cc3eb6b676dc3ef9c37384005483683b'],
  ['alphabet-v4.txt', 26249, '28b2362ad4ab2dc38769aa72feb535e3a9ddb3fd2a7585a05920e6393b1dc7f7'],
] as const
export const SPEECH = [
  ['voice-zh-q8.bin', 26342340, '68c9c943840f7d9cf3e8a4970ba50f404feb5277f611fa82b7e72267786fa84a'],
  ['voice-zh.txt', 13366, '6fed8c6c248516f38e7faa19404b57413e8ce259f1cbc1fa4aebc86eac32fdfd'],
] as const
export const CACHE = 'cutpact-ocr-v4-ort-1.31.1'
export const enginePath = () => new URL('./engine/', document.baseURI).href
