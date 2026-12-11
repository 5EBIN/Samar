# Regenerate reference vectors with the official implementation: pip install model2vec==0.12.1
import json, sys
from model2vec import StaticModel
m = StaticModel.from_pretrained(sys.argv[1] if len(sys.argv) > 1 else "models/blink-8M")
S = ["Can I return a gift card?", "Refunds go back to the original payment method within 5 to 7 business days.",
     "Book a doctor in Abu Dhabi today", "مرحبا بالعالم", "def parse_date(s): return datetime.strptime(s, '%Y-%m-%d')", "", "   ", "a" * 3000]
json.dump({"s": S, "v": m.encode(S).tolist()}, open("models/golden/blink-8M.golden.json", "w"))
