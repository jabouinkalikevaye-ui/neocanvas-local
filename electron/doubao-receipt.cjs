// Doubao's rendered Chinese typography changes middle dots while retaining
// the message itself. Compare every character, allowing only this observed
// presentation equivalence and paragraph whitespace.
const canonicalPrompt=value=>String(value||'').replace(/[\u30fb\uff65]/g,'\u00b7').replace(/\s+/g,'');
const matchesPrompt=(actual,expected)=>!!canonicalPrompt(expected)&&canonicalPrompt(actual).includes(canonicalPrompt(expected));
module.exports={canonicalPrompt,matchesPrompt};
