// Twenty messy table files for the data tools, made in code so they stay small in the repo. Written for this project.
const big = () => {
  const rows = ['id,name,city,amount,code,note'];
  for (let i = 0; i < 100_000; i++) rows.push(`${i},Name ${i},${['Dubai', 'Kochi', 'Pune', 'Muscat'][i % 4]},${(i * 7.31).toFixed(2)},${String(i % 1000).padStart(5, '0')},"note, ${i}"`);
  return rows.join('\n') + '\n';
};
export type Messy = { name: string; text: string; delim: ',' | ';' | '\t' };
export const MESSY: Messy[] = [
  { name: 'Plain', delim: ',', text: 'a,b,c\n1,2,3\n4,5,6\n' },
  { name: 'Byte-order mark', delim: ',', text: '﻿name,city\nAisha,Dubai\n' },
  { name: 'Windows line ends', delim: ',', text: 'a,b\r\n1,2\r\n3,4\r\n' },
  { name: 'Old Mac line ends', delim: ',', text: 'a,b\r1,2\r3,4\r' },
  { name: 'Quoted commas and quotes', delim: ',', text: 'name,quote\n"Khan, Omar","He said ""hi"""\n' },
  { name: 'Line breaks inside quotes', delim: ',', text: 'id,address\n1,"Villa 22\nStreet 13\nDubai"\n2,"one line"\n' },
  { name: 'Semicolons', delim: ';', text: 'name;price;note\nFlat white;18,50;AED\nBun;14,00;"with ; inside"\n' },
  { name: 'Tabs', delim: '\t', text: 'name\tcity\tnote\nAisha\tDubai\thas, comma\nOmar\tAbu Dhabi\t\n' },
  { name: 'Ragged rows', delim: ',', text: 'a,b,c\n1,2\n3,4,5,6\n7\n' },
  { name: 'Trailing empty columns', delim: ',', text: 'a,b,,\n1,2,,\n' },
  { name: 'Blank lines', delim: ',', text: 'a,b\n\n1,2\n\n\n3,4\n' },
  { name: 'Leading zeros and phone numbers', delim: ',', text: 'zip,id,phone\n00123,007,+971501112233\n01234,0,0501112233\n' },
  { name: 'Formula-like cells', delim: ',', text: 'cell\n=SUM(A1:A2)\n+1\n-42\n@cmd\n"\tTabbed"\n=HYPERLINK("http://x","y")\n' },
  { name: 'Arabic and Hindi', delim: ',', text: 'name,city\nعائشة,دبي\nप्रिया,कोच्चि\n' },
  { name: 'Emoji', delim: ',', text: 'item,mood\ncoffee,☕😀\nfamily,👨‍👩‍👧\n' },
  { name: 'Duplicate headers', delim: ',', text: 'name,name,value\na,b,1\n' },
  { name: 'Header only', delim: ',', text: 'a,b,c\n' },
  { name: 'Very long field', delim: ',', text: `a,b\n1,"${'x'.repeat(200_000)}"\n` },
  { name: 'Quote in the middle of a field', delim: ',', text: 'a,b\n5" screen,ok\n' },
  { name: '100,000 rows', delim: ',', text: big() },
];
