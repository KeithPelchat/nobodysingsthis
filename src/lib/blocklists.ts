// Fast local word lists. The Claude moderation check (moderation.ts) is the main
// filter; these catch the obvious cases instantly and still work if the API is down.
// Words are matched on whole words after lowercasing and undoing common l33t swaps.

export const SLURS = [
  "nigger", "nigga", "niggas", "faggot", "fag", "fags", "dyke", "tranny", "retard", "retarded",
  "spic", "spick", "chink", "gook", "kike", "wetback", "beaner", "towelhead", "raghead",
  "coon", "jigaboo", "porchmonkey", "sandnigger", "paki", "gyp", "gypped", "shemale", "kyke",
];

export const SEXUAL = [
  "sex", "sexy", "sexual", "porn", "porno", "nude", "nudes", "naked", "boobs", "boob", "tits",
  "titties", "penis", "dick", "cock", "pussy", "vagina", "cum", "cumming", "orgasm", "horny",
  "blowjob", "handjob", "anal", "dildo", "vibrator", "erection", "boner", "milf", "hooker",
  "stripper", "fuck", "fucking", "fucked", "motherfucker", "slut", "whore", "thong", "kinky",
  "bdsm", "threesome", "hump", "humping", "booty call", "one night stand", "make love",
];

export const DRUGS = [
  "weed", "marijuana", "cannabis", "stoned", "high af", "cocaine", "meth", "heroin", "fentanyl", "molly", "mdma", "ecstasy", "lsd", "acid trip",
  "shrooms", "ketamine", "xanax", "percocet", "oxycontin", "opioid", "bong", "drugs", "snort", "snorting",
];

export const VIOLENCE = [ "murder", "murdered", "strangle", "beat you up", "i will hurt", "gonna hurt", "dead meat", "rape", "raped",
  "kidnap", "torture",
];

export const SELF_HARM = [
  "suicide", "kill myself", "kill yourself", "kys", "self harm", "self-harm", "cut myself",
  "cutting myself", "end it all", "want to die", "overdose",
];

export const CRIME_CLAIMS = [
  "arrested", "convicted", "felon", "felony", "embezzle", "embezzled", "fraud", "shoplift", "shoplifted", "dui", "drunk driving",
  "molest", "molested", "pedophile",
];

// Real artists and bands people are likely to type for these styles. Not exhaustive:
// the Claude check catches the rest. Multi-word names are matched as phrases.
export const ARTISTS = [
  "celine dion", "whitney houston", "mariah carey", "taylor swift",
  "taylor's version", "beyonce", "beyoncé", "rihanna", "lady gaga", "ariana grande", "billie eilish",
  "olivia rodrigo", "dua lipa", "katy perry", "kelly clarkson", "shania twain",
  "dolly parton", "reba mcentire", "carrie underwood", "miranda lambert", "kacey musgraves",
  "luke bryan", "luke combs", "morgan wallen", "garth brooks", "blake shelton", "kenny chesney",
  "tim mcgraw", "johnny cash", "willie nelson", "chris stapleton", "zach bryan", "jason aldean",
  "my chemical romance", "fall out boy", "panic at the disco", "panic! at the disco", "paramore",
  "blink-182", "blink 182", "green day", "good charlotte", "simple plan", "sum 41", "avril lavigne",
  "dashboard confessional", "jimmy eat world", "yellowcard", "the all-american rejects",
  "bon jovi", "bonnie tyler", "meat loaf", "aerosmith", "def leppard",
  "guns n roses", "guns n' roses", "freddie mercury", "air supply",
  "michael buble", "michael bublé", "frank sinatra", "dean martin", "bing crosby",
  "nat king cole", "elvis presley", "andy williams", "tony bennett", "harry connick",
  "eminem", "kendrick lamar", "kanye", "kanye west", "jay-z", "jay z", "snoop dogg",
  "nicki minaj", "cardi b", "travis scott", "post malone", "lil wayne", "50 cent", "dr dre", "dr. dre",
  "ice cube", "tupac", "2pac", "notorious b.i.g.", "megan thee stallion", "doja cat",
  "the beatles", "beatles", "elton john", "ed sheeran", "bruno mars", "justin bieber", "bieber",
  "harry styles", "one direction", "coldplay", "imagine dragons", "maroon 5", "nickelback",
  "metallica", "ac/dc", "acdc", "nirvana", "foo fighters", "pearl jam", "linkin park", "evanescence",
  "weird al", "weird al yankovic", "barry manilow", "michael jackson", "the weeknd", "sabrina carpenter", "chappell roan",
];

// Song titles people commonly reference. The Claude check covers the long tail.
export const SONG_TITLES = [
  "all i want for christmas is you", "my heart will go on", "i will always love you",
  "jingle bell rock", "last christmas", "rockin around the christmas tree", "feliz navidad",
  "white christmas", "let it go", "bohemian rhapsody", "don't stop believin", "dont stop believin",
  "livin on a prayer", "total eclipse of the heart", "sweet caroline", "friends in low places",
  "jolene", "before he cheats", "welcome to the black parade", "sugar we're goin down",
  "mr. brightside", "mr brightside", "happy birthday to you", "shake it off", "baby shark",
  "despacito", "old town road", "hotline bling", "lose yourself",
];

export const VOICE_IMITATION_PATTERNS = [
  /\bin the (voice|style) of\b/i,
  /\bsound(s|ing)? (just )?like\b/i,
  /\bsung by\b/i,
  /\bsing(s)? like\b/i,
  /\bcover of\b/i,
  /\bparody of\b/i,
];
