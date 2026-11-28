import {readdir,readFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
// getAddress has an optional chainId argument. Array callbacks pass an index;
// the result can silently switch checksum schemes for the second participant.
for(const directory of ['src','browser']) {
  for(const file of await readdir(new URL(directory+'/',root))) {
    if(!file.endsWith('.mjs'))continue;
    const source=await readFile(new URL(directory+'/'+file,root),'utf8');
    if(/\.\s*(?:map|filter|some|every|forEach)\s*\(\s*getAddress\s*\)/.test(source))
      throw new Error(directory+'/'+file+': wrap getAddress in an explicit one-argument callback');
  }
}
