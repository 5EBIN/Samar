import json,sys;from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer as V
v=V();S=json.load(open(sys.argv[1]));print(json.dumps([v.polarity_scores(s)['compound'] for s in S]))
