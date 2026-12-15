// Thirty-one more texts for the token counter: prompts, code, data and other languages. Written for this project.
const code = `export function median(xs: number[]): number {\n  const s = [...xs].sort((a, b) => a - b);\n  const m = s.length >> 1;\n  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;\n}\n`;
const py = 'def fib(n):\n    a, b = 0, 1\n    for _ in range(n):\n        a, b = b, a + b\n    return a\n\nprint([fib(i) for i in range(10)])\n';
const json = JSON.stringify({ id: 42, name: 'Saltbush Coffee', tags: ['coffee', 'bread'], open: { mon: '07:00-19:00', sat: '08:00-20:00' }, rating: null }, null, 2);
const csv = 'name,price,note\nFlat white,18,AED\nFilter of the day,16,AED\nCardamom bun,14,AED\n';
const html = '<section class="hero"><h1>Slow coffee</h1><p>Warm bread and a table by the window.</p><a href="/menu">Menu</a></section>';
const sql = 'SELECT c.name, COUNT(o.id) AS orders FROM customers c LEFT JOIN orders o ON o.customer_id = c.id WHERE o.created_at > NOW() - INTERVAL 30 DAY GROUP BY c.name ORDER BY orders DESC LIMIT 10;';
export const MORE: { name: string; text: string }[] = [
  { name: 'System prompt', text: 'You are a careful assistant. Answer in three short bullet points, cite the source line for each, and say "not in the text" when the answer is missing.' },
  { name: 'Review prompt', text: 'You are a senior reviewer. Read the pull request below and list:\n1. Bugs, with file and line\n2. Security issues\n3. One suggestion to simplify\n\nKeep each point under 25 words.' },
  { name: 'Email', text: 'Hi Sara,\n\nThanks for the quick reply. Could we move Thursday’s call to 3 pm? I’ll send the updated slides before then.\n\nBest,\nOmar' },
  { name: 'TypeScript', text: code },
  { name: 'Python', text: py },
  { name: 'JSON', text: json },
  { name: 'CSV', text: csv },
  { name: 'HTML', text: html },
  { name: 'SQL', text: sql },
  { name: 'Markdown', text: '# Release notes\n\n- **Faster** PDF compress\n- New *OCR* clean-up\n\n> Tip: use `Balanced` for most files.\n\n[Read more](https://example.com)' },
  { name: 'Legal', text: 'The Licensee shall not sublicense, assign or transfer the rights granted hereunder without the prior written consent of the Licensor, which shall not be unreasonably withheld.' },
  { name: 'Medical leaflet', text: 'Take one tablet twice a day with food. Do not take more than four tablets in 24 hours. Ask your pharmacist if you are unsure.' },
  { name: 'Numbers', text: '3.14159 2.71828 1.41421 1729 65536 1,000,000 0.000001 -42 +7 1e10 0xFF 0b1010' },
  { name: 'Long word', text: 'Pneumonoultramicroscopicsilicovolcanoconiosis and antidisestablishmentarianism are long words.' },
  { name: 'All capitals', text: 'PLEASE READ THE INSTRUCTIONS CAREFULLY BEFORE YOU START THE TEST.' },
  { name: 'Repeated characters', text: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
  { name: 'Whitespace heavy', text: 'a    b\t\tc\n\n\n\nd        e' },
  { name: 'Arabic paragraph', text: 'يسعدنا استقبالكم في مقهانا الصغير. نحمص القهوة كل يوم ثلاثاء في الغرفة الخلفية، ونخبز الخبز كل صباح. تعالوا مبكراً واحصلوا على أول فنجان مجاناً.' },
  { name: 'Hindi paragraph', text: 'हमारे छोटे कैफ़े में आपका स्वागत है। हम हर मंगलवार को पीछे के कमरे में कॉफ़ी भूनते हैं और हर सुबह ताज़ी ब्रेड बनाते हैं।' },
  { name: 'Urdu', text: 'ہم ہر روز صبح سات بجے کھلتے ہیں اور تازہ روٹی بناتے ہیں۔' },
  { name: 'Chinese', text: '我们每天早上七点开门。咖啡是新鲜烘焙的，面包来自我们自己的烤箱。' },
  { name: 'Japanese', text: '毎朝七時に開店します。コーヒーは自家焙煎で、パンは自家製です。' },
  { name: 'Russian', text: 'Мы открываемся каждый день в семь утра. Кофе свежий, а хлеб из нашей печи.' },
  { name: 'Spanish', text: 'Abrimos todos los días a las siete. El café es fresco y el pan sale de nuestro horno.' },
  { name: 'German', text: 'Wir öffnen jeden Tag um sieben Uhr. Der Kaffee ist frisch und das Brot kommt aus unserem Ofen.' },
  { name: 'Tamil', text: 'நாங்கள் ஒவ்வொரு நாளும் காலை ஏழு மணிக்கு திறக்கிறோம்.' },
  { name: 'Emoji only', text: '😀😃😄😁😆😅😂🤣🥲☺️😊😇🙂🙃😉😌😍🥰😘' },
  { name: 'Base64', text: 'U2FsdGVkX1+u3Zl0Jt9mZQ2aKcE3b4f1Qz8x7Yw6Vt5Ur4Ts3Rq2Po1Nm0Lk9Jh8Gf7Ed6Cb5Za4Yx3Ww2Vv1Uu0Tt==' },
  { name: 'URL list', text: 'https://example.com/a?b=1\nhttps://example.org/path/to/page#section\nmailto:hello@example.com' },
  { name: 'Thai', text: 'เราเปิดทุกวันตั้งแต่เจ็ดโมงเช้า กาแฟสดและขนมปังอบใหม่ทุกวัน' },
  { name: 'Chat log', text: 'user: hi\nassistant: Hello! How can I help?\nuser: what time do you open\nassistant: We open at 7 am every day.' },
];
