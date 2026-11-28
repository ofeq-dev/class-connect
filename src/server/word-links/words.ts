/**
 * The words a word link is drawn from: common, concrete, easy to spell, 3–7 lowercase letters.
 * Left out on purpose: words with a homophone (blue/blew, sun/son, bread/bred) so a link read
 * aloud is typed one way, words spelt differently in British and American English, words with
 * silent letters that trip spelling, and anything that reads badly next to another word.
 */
export const WORDS: readonly string[] = [
  // Animals
  "bird", "camel", "crab", "crane", "dolphin", "dragon", "eagle", "falcon", "finch", "fox", "frog",
  "goat", "koala", "lion", "otter", "owl", "panda", "parrot", "rabbit", "robin", "squid", "swan",
  "tiger", "turtle", "wolf", "zebra", "badger", "beaver", "bison", "gecko", "heron", "lizard",
  "magpie", "penguin", "pony", "puffin", "raven", "seal", "spider", "walrus",
  // Plants and food
  "apple", "bagel", "cactus", "cheese", "cherry", "daisy", "fern", "fig", "ginger", "grape",
  "honey", "jelly", "lemon", "lily", "lime", "lotus", "mango", "maple", "melon", "mint", "moss",
  "noodle", "oak", "olive", "onion", "orange", "peach", "pepper", "pine", "potato", "sugar",
  "toast", "tomato", "tulip", "walnut", "wheat", "acorn", "almond", "banana", "basil",
  "butter", "cookie", "kiwi", "muffin", "pasta", "peanut", "pickle", "pizza", "pumpkin",
  "radish", "turnip", "waffle",
  // Places and nature
  "canyon", "cloud", "coast", "comet", "delta", "earth", "field", "forest", "garden",
  "hill", "lake", "meadow", "moon", "oasis", "ocean", "orbit", "planet", "pond", "river",
  "snow", "star", "stone", "storm", "summit", "valley", "pebble", "marble", "jungle", "lagoon",
  "volcano", "rocket", "sky", "breeze", "thunder", "rainbow",
  // Things
  "anchor", "arrow", "badge", "basket", "bench", "bottle", "brick", "bridge", "brush", "cabin",
  "candle", "canoe", "castle", "chair", "clock", "cotton", "crown", "cup", "drum", "easel",
  "feather", "flag", "fork", "gate", "glass", "globe", "guitar", "hammer", "hat", "jacket",
  "jar", "kettle", "kite", "ladder", "lamp", "mirror", "mug", "nest", "paddle", "paper",
  "pencil", "piano", "pillow", "pocket", "puzzle", "radio", "saddle", "shell", "ship", "sled",
  "sock", "sofa", "spoon", "table", "tower", "train", "violin", "wagon", "window", "yarn",
  "button", "camera", "helmet", "magnet", "rope", "ticket", "trumpet", "tunnel", "wallet",
  // Colours and kind words
  "amber", "golden", "green", "ivory", "pink", "purple", "ruby", "silver", "yellow", "brave",
  "bright", "calm", "clever", "crisp", "eager", "fancy", "gentle", "glad", "happy", "jolly",
  "kind", "lucky", "mighty", "misty", "noble", "proud", "rapid", "shiny", "sleepy", "smooth",
  "swift", "tidy", "warm", "cheery", "cosmic", "dizzy", "fuzzy", "humble", "nimble", "polite",
];
