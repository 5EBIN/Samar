// The Website maker's café sample (Sebin, 2026-12-21): Samar, the demo café, with its 17 products, five text
// blocks and its photos. Everything is made up; the phone number is not in use and the email domain is .example.
// Photos: CC0 1.0 from Wikimedia Commons (credits on /licenses), served from /samples/cafe/ and fetched only after the
// tool has opened. Until each arrives, a 16 px placeholder of the same shape stands in, so the six designs never change
// (they depend only on whether there is a home photo). The landing page generator keeps its own café sample.
import type { PageKind, TextType } from '@/engines/sitegen/route';

export type SamplePic = { file: string; w: number; h: number; lqip: string };
/** Shown with the sample, on the licences page and in an export's NOTICE.txt while sample photos are in it. */
export const SAMPLE_PHOTO_NOTE = 'Sample photos are from Wikimedia Commons (CC0, public domain). Replace them with your own before you publish.';
/** Every src a sample photo has had in this tab (placeholders and fetched files), so an export can tell it carries one. */
export const SAMPLE_SRCS = new Set<string>();
export const CAFE_BRIEF = {
  name: "Samar",
  tag: "Slow coffee, warm bakes and a table by the window",
  sub: "A small neighbourhood café that roasts its own beans, bakes from 6 am and serves breakfast until 3 pm.",
  features: "Roasted here: Espresso and filter from beans we roast every Tuesday.\nBaked here: Croissants, buns and cakes from our own oven, from 6 am.\nBreakfast till 3: Avocado toast, shakshuka and yogurt pots, every day.\nRoom to stay: 40 seats, quiet corners, fast Wi-Fi and sockets at the long table.",
  goal: "visit",
  area: "Harbour Quarter, Port Linden",
  hours: "Mon–Fri: 7 am – 7 pm\nSat: 8 am – 8 pm\nSun: 8 am – 4 pm",
  items: "",
  audience: "Neighbours, remote workers, students and anyone who wants a slow breakfast.",
  phone: "+971 4 000 0142",
  email: "hello@samar.example",
  address: "14 Lantern Row, Harbour Quarter, Port Linden",
  social: "",
  langs: "",
} as const;
export const CAFE_HOME: SamplePic = { file: 'home.webp', w: 800, h: 669, lqip: "data:image/webp;base64,UklGRmQAAABXRUJQVlA4IFgAAACQAQCdASoQAA0AA4BaJQAARu3f4gAA/q1o9W8hM76fUKIvgEmYl3nn+fwvFP3jtygCiY4+nULt2bm4MNLLz8XsH+VlIlHzEiuehJw+AcsLiuO9RkecHAAA" };
export const CAFE_PRODUCTS: { name: string; price: string; note: string; tag: string; pic: SamplePic }[] = [
  { name: "Espresso", price: "AED 12", note: "A double shot of the house blend: dark chocolate and red fruit.", tag: "Coffee", pic: { file: 'espresso.webp', w: 480, h: 321, lqip: "data:image/webp;base64,UklGRlwAAABXRUJQVlA4IFAAAADwAQCdASoQAAsABUB8JbACdLoAAPQ/hGAA/SDMpuwhx2d3OwzslK4z72mPYFxH68h+50MXhe3HCiI/SbXt+F+ipMh5XSs5bO1XBDFwhzwAAA==" } },
  { name: "Long black", price: "AED 14", note: "Hot water topped with a double shot, crema on top.", tag: "Coffee", pic: { file: 'long-black.webp', w: 480, h: 320, lqip: "data:image/webp;base64,UklGRkgAAABXRUJQVlA4IDwAAADQAQCdASoQAAsAA4BaJZwAAlxG5gNCgAD+8eCoOIrTGCwhJV+UiYI7WhwZlmVts/wvv5dTKa5u7Pf4AAA=" } },
  { name: "Flat white", price: "AED 17", note: "Double shot with silky steamed milk.", tag: "Coffee", pic: { file: 'flat-white.webp', w: 480, h: 329, lqip: "data:image/webp;base64,UklGRlIAAABXRUJQVlA4IEYAAADQAQCdASoQAAsABUB8JQBOgBh0ihpOAAD+xyG8nYzbTnWOb2TSQZ3yweWXCoeKOCmzBqDmSNAAHevQS7b5E61JgDLXMAAA" } },
  { name: "Café latte", price: "AED 18", note: "Mild and milky, served with a small butter cookie.", tag: "Coffee", pic: { file: 'cafe-latte.webp', w: 480, h: 401, lqip: "data:image/webp;base64,UklGRmQAAABXRUJQVlA4IFgAAACQAQCdASoQAA0AA4BaJQAARu3f4gAA/q1o9W8hM76fUKIvgEmYl3nn+fwvFP3jtygCiY4+nULt2bm4MNLLz8XsH+VlIlHzEiuehJw+AcsLiuO9RkecHAAA" } },
  { name: "Spiced chai latte", price: "AED 18", note: "House chai syrup, steamed milk and a dusting of cinnamon.", tag: "Coffee", pic: { file: 'spiced-chai-latte.webp', w: 360, h: 480, lqip: "data:image/webp;base64,UklGRnAAAABXRUJQVlA4IGQAAAAwAgCdASoMABAAA4BaJbACdAYwdbTpnd9aYAD9v3SkDtDtKaFIEtNkO0jhGisFEocn4MaKrogIqJX4xVr674o8EgFGrbY7uj2/gDikFBTNlvyNABzitUtpoIb2ie9BWU5nboAA" } },
  { name: "Iced matcha latte", price: "AED 22", note: "Stone-ground matcha over ice with your choice of milk.", tag: "Cold drinks", pic: { file: 'iced-matcha-latte.webp', w: 360, h: 480, lqip: "data:image/webp;base64,UklGRnIAAABXRUJQVlA4IGYAAABwAgCdASoMABAAA4BaJZACdAYtplHWh62iJCoAAP7PeqHjGCiea/ydBNQmUSSdr3UQOFd6+grZfGhj+IJrbTW9pk4DfKEFy5HtkobNZU3a+HEMsZiumbztFN3899yLwlqT8BCsAAA=" } },
  { name: "Iced mocha", price: "AED 22", note: "Espresso, dark chocolate and cold milk, topped with cream.", tag: "Cold drinks", pic: { file: 'iced-mocha.webp', w: 360, h: 480, lqip: "data:image/webp;base64,UklGRmoAAABXRUJQVlA4IF4AAAAQAgCdASoMABAAA4BaJQBOgBuyLWhNNTlAAP6tnsSus2RyxR4Py146rq72NHydMSuBHKbbpwllSysYXyA8T3sCNO3MK4fgSiDx6MeOx4GYAY1WsTS7Xr6WaozMAAAA" } },
  { name: "Butter croissant", price: "AED 11", note: "Laminated over three days and baked every morning.", tag: "Bakery", pic: { file: 'butter-croissant.webp', w: 480, h: 317, lqip: "data:image/webp;base64,UklGRnYAAABXRUJQVlA4IGoAAAAwAgCdASoQAAsAA4BaJbACdLoAAhZc5yFyAADOAZYErDVoQU/BWHnf4YC6EvjuY41RUSYWIh5632r8UzU6TKEtBovXVNGj47fB8LuBVe8MOBHH6D1/lScmiqFRwz5PHlsPpOS023OxZtwA" } },
  { name: "Almond croissant", price: "AED 15", note: "Twice baked with almond cream and toasted almond flakes.", tag: "Bakery", pic: { file: 'almond-croissant.webp', w: 270, h: 480, lqip: "data:image/webp;base64,UklGRmAAAABXRUJQVlA4IFQAAADwAQCdASoJABAAA4BaJZwCdAEO4RZT6AAA/ty/9iTrHwlc/mTDTnQzYK4w/kWrgGiFLCs5HLwvTqEoCWeoik//G2lN/KrqM62BnKYpES9uwfQAAAA=" } },
  { name: "Cinnamon knot", price: "AED 14", note: "Cardamom dough, cinnamon sugar crust, baked at 6 am.", tag: "Bakery", pic: { file: 'cinnamon-knot.webp', w: 480, h: 392, lqip: "data:image/webp;base64,UklGRnIAAABXRUJQVlA4IGYAAAAwAgCdASoQAA0AA4BaJbACdAYs3WTtX5YIAADKsatjql/Tzwgsfz4S6S4jqIeZL5RIRlj9vzXdKC3B5wA7eqLNjuyCWDtYEyAsLaLua1Qh2yEOJuvjoumDhGllQLmIJ6z6kJgAAAA=" } },
  { name: "Banana bread", price: "AED 13", note: "A thick slice, toasted, with salted butter.", tag: "Bakery", pic: { file: 'banana-bread.webp', w: 480, h: 392, lqip: "data:image/webp;base64,UklGRngAAABXRUJQVlA4IGwAAABQAgCdASoQAA0AA4BaJYwCdAYul2s8KshL7uAA/t41wD7fBRHnKlOYIe2w9Zrn3d9HukEgvSVkicmOC7kMw5n8WMKzYpCgYkpAce4CLb758ev3Jjgm6VZIdmg5v3BS5pv3nvOSWXH3/yoAAAA=" } },
  { name: "Chocolate chunk cookie", price: "AED 9", note: "Brown butter dough with 70% dark chocolate.", tag: "Bakery", pic: { file: 'chocolate-chunk-cookie.webp', w: 480, h: 360, lqip: "data:image/webp;base64,UklGRl4AAABXRUJQVlA4IFIAAAAQAgCdASoQAAwAA4BaJQBOgBwuF/DG9hAAAP6ZSfMdO0U8nznh6BYsCstcGvNe4v1liNW61YVGgp7pbYTbiKSRmS9KU/Q1IIC/oaubWp/2EkAA" } },
  { name: "Carrot cake", price: "AED 19", note: "Walnuts, warm spice and cream cheese frosting.", tag: "Bakery", pic: { file: 'carrot-cake.webp', w: 480, h: 327, lqip: "data:image/webp;base64,UklGRmQAAABXRUJQVlA4IFgAAAAQAgCdASoQAAsAA4BaJYwCdACqrnejCYlAAPkFVjkagLHVt6No+7w8OR1REcoQSTk2fnA0Fhf9mo0g9n5wc4tlroUr0M3ne43P+b3Q2yDAJMcCLp3lQAAA" } },
  { name: "Avocado toast", price: "AED 38", note: "Sourdough, smashed avocado, rocket and pickled red onion.", tag: "Breakfast", pic: { file: 'avocado-toast.webp', w: 472, h: 480, lqip: "data:image/webp;base64,UklGRpAAAABXRUJQVlA4IIQAAACwAgCdASoQABAAA4BaJbACdLoAEJaZdnofZq85cgAA/mqIYpJadOUVyQwF+cOM3ET//OKfMmkgaMLdaF5qJK/F6Gc1Gvbx0NDGCpbFkqa3trEO+RiwVaB26kIRyJZju2pr36jix2+pp6AbUrBqqU6sRO3jBp55WlcT/7VTQwKe4ahvIAA=" } },
  { name: "Shakshuka", price: "AED 42", note: "Eggs baked in pepper and tomato sauce, with feta and toasted sourdough.", tag: "Breakfast", pic: { file: 'shakshuka.webp', w: 480, h: 324, lqip: "data:image/webp;base64,UklGRnYAAABXRUJQVlA4IGoAAABQAgCdASoQAAsAA4BaJbACdAYr7LCr9q9SP4AA/bUQ5VXWTlVzCsXRXZ9iDUXCO8HeWfZBk959ORQmW9NxLuj0AmzCIAND/BZjKsZhNmX5IFGYZkJq2vfkVvLOnPLZxlEZs1+49p2UQAAA" } },
  { name: "Yogurt and berry pot", price: "AED 21", note: "Thick yogurt, blueberries, raspberries and blackberries.", tag: "Breakfast", pic: { file: 'yogurt-and-berry-pot.webp', w: 480, h: 360, lqip: "data:image/webp;base64,UklGRnoAAABXRUJQVlA4IG4AAAAQAgCdASoQAAwAA4BaJQBOgNNhzMqmwalwAP6rmlkBe4tL93kwUhdemoNs75zt0xzrTQg9lPTDqMh9v7uN+Qt5fFIyPzFoJohCCW7b/R0Zu1Nu7U5jEkqZWEIek9iqsu3W+YU+/DaxZNoQyuAAAA==" } },
  { name: "House espresso beans, 250 g", price: "AED 55", note: "Roasted here every Tuesday. We grind them for you on request.", tag: "Take home", pic: { file: 'house-espresso-beans-250-g.webp', w: 480, h: 320, lqip: "data:image/webp;base64,UklGRkgAAABXRUJQVlA4IDwAAADwAQCdASoQAAsABUB8JYwCdAD7IyegbwAA/jqxbutD5QPCQBx3ykip59ovQBdkipu8qQnBO5INDbTd6AA=" } },
];
export const CAFE_EXTRAS: { head: string; text: string; page: PageKind; type: TextType }[] = [
  { head: "Our story", text: "Samar opened in 2019 in an old ship chandler's shop on Lantern Row. We roast our own beans every Tuesday in a small drum roaster behind the counter. Everything in the pastry case is baked here, starting at 6 am.", page: "about", type: "story" },
  { head: "Who we are", text: "Mira runs the bar and the roaster. Tomás bakes the croissants, buns and cakes. A team of six keeps the floor running, seven days a week.", page: "about", type: "team" },
  { head: "Catering and events", text: "Pastry boxes for 10 to 60 people, ordered two days ahead. Coffee for meetings: one urn of filter coffee pours 20 cups. The back room seats 16 for workshops and birthdays. Ask us by email.", page: "home", type: "offer" },
  { head: "Getting here", text: "Two minutes' walk from the Harbour Quarter tram stop. Bike racks out front; paid parking on Quay Street. Step-free entrance and an accessible toilet.", page: "visit", type: "visit" },
  { head: "Good to know", text: "Laptops are welcome at the long table; on weekends we ask you to free it at lunchtime. Dogs are welcome on the terrace. Oat, almond and soy milk at no extra charge.", page: "visit", type: "policy" },
];
