// The dev diary: chapters in the order things happened: one per falling object, plus where it all started,
// what got cut and the design rules found on the way. The words are Leo's own, from the chat the game was made in (10 December 2026),
// lightly trimmed. Edit freely: this file is only text.
//
// Each chapter is a row of short slides the player swipes through, like a post with several pictures;
// the card only closes on the last one.
//
// kind:   the object whose first use opens the chapter; a chapter without one comes in its turn, between them
// letters: a chapter without an object also waits until the player has sorted this many letters
// timeline: false leaves it off the timeline in the last chapter
// when:   shown small above the title
// time:   shown on the timeline in the last chapter (defaults to the time in when)
// slides: each one is { text }, optionally with tag (a small heading, such as 'How it changed'),
//         img and caption; { timeline: true } draws every chapter's time in a row; share: true adds a share button

const CHANGED = 'How it changed';

export const CHAPTERS = [
  {
    id: 'welcome', title: 'Welcome', timeline: false,
    slides: [
      { text: 'This is a game that came out of an 8 hour experiment.' },
      { text: 'Follow me on my journey on how it came to be.' },
    ],
  },
  {
    id: 'idea', letters: 4, when: 'Years before', time: 'Years', title: 'The idea',
    slides: [
      { text: 'I had been thinking about this idea for years.' },
      { text: 'Swiping to the left and right as a main mechanic would be quite fun. It would give that addictive bubble wrap feeling that I always crave.' },
      { text: 'In my mind the game was very abstract. Just swiping to the right and left at a constant pace, with something to expand it.' },
      { text: 'I just hadn\'t gotten around to actually trying it and making a prototype.' },
      { text: 'Making game prototypes in three.js came as a suggestion from a former colleague of mine, as a quick way to prototype.' },
      { text: 'I\'ve been experimenting with it for a few weeks now, and it\'s incredibly effective for creating small prototypes with little overhead.' },
    ],
  },
  {
    id: 'start', letters: 8, when: '10 December, 15:59', title: 'Getting started',
    slides: [
      { text: 'So I started: a game in three.js where you have coloured blocks, red and blue, that you swipe left or right depending on their colour and shape.' },
      { text: 'Then, halfway through writing that down: actually, maybe it should be a mail sorting game.' },
      { tag: 'Why mail', text: 'Sorting mail gives the swiping a reason.' },
      { text: 'The mail dwindles down slowly, swaying left and right, with mailboxes to the left and right. You have to hit the correct mailbox at the correct time. Like a rhythm game.' },
      { img: 'diary/first-mockup.jpg', caption: 'The first mockup. Four mailboxes, two on each side.' },
    ],
  },
  {
    id: 'mailboxes', when: '10 December, 18:25', title: 'Two mailboxes',
    slides: [
      { text: 'In the first version there were four mailboxes to sort into.', img: 'diary/first-mockup.jpg' },
      { text: 'The problem became that sometimes the player had to swipe the next letter before the lowest one, to fit it into its box.' },
      { text: 'This was very confusing and hard to keep track of.' },
      { text: 'So I removed the middle mailboxes and only kept the bottom ones.', img: 'diary/two-mailboxes.jpg' },
      { tag: 'Why blue and red', text: 'Blue on the left and red on the right, since that\'s how the Nintendo Switch controller colours were at release. I thought it\'s a nice standard.' },
      { tag: 'Why blue and red', text: 'They do make blue and red Joy-Cons for either hand if you want, so it\'s not a rule written in stone. But I like it!' },
    ],
  },
  {
    id: 'parcel', kind: 'parcel', when: '10 December, 18:25', title: 'Parcels',
    slides: [
      { text: 'I think there should be some other way to expand the game than more mailboxes.' },
      { text: 'Perhaps a package that has to be swiped twice: first it goes to the mailbox, and then you swipe again to push it in.', img: 'diary/parcel-at-mailbox.jpg' },
      { tag: CHANGED, text: 'I got feedback that it was hard to know what colour the parcels are. So the coloured tape got wider, and the stamp moved from the top to a front corner.', img: 'diary/parcel-before-after.jpg' },
    ],
  },
  {
    id: 'bundle', kind: 'bundle', when: '10 December, 18:52', title: 'Bundles',
    slides: [
      { text: 'This started as a wrapped present that you unwrap by holding your finger on it before you swipe.' },
      { text: 'One kind showed its colour before opening, and one revealed it after.', img: 'diary/present-mystery.jpg' },
      { tag: 'Why', text: 'Revealing the colour at the same time as it opens stops the player from being able to plan ahead. It became stressful and reactionary.' },
      { tag: 'Why', text: 'I want the game to be smooth and rhythmic, so I got rid of the mystery box and made them always have a colour from the start.' },
      { tag: 'A design rule', text: 'This became a design rule for the whole project: the player should be able to plan ahead.' },
      { tag: CHANGED, text: 'Then I thought: why would a post office open someone else\'s gifts? That doesn\'t make sense.' },
      { tag: CHANGED, text: 'So bundles it is, that makes more sense! Letters of the same colour tied together, that you unpack before putting them in the mailbox.', img: 'diary/bundle-evolution.jpg' },
      { tag: CHANGED, text: 'It also got a different silhouette from the parcel, so you can tell them apart at a glance.' },
      { tag: 'A design rule', text: 'Making the silhouette different for each item became an important design rule for the whole game.' },
      { tag: 'Why', text: 'It was hard to find something else for swiping down. Pulling the ribbon was a fun idea, and it made more sense than holding.' },
      { tag: 'Why', text: 'It would also give room for something else to be interacted with using hold. Like pulling the cork off a bottle!' },
      { tag: CHANGED, text: 'So I made it swipe down to open instead of hold: you pull the ribbon. The bow got white and bigger, and it spins when you open it.' },
      { tag: CHANGED, text: 'It was a bit confusing that a bundle could have several letters in it, but you only needed to swipe it once. So now it has one letter, or sometimes two.' },
      { tag: 'Why', text: 'I wanted a falling item to never have more than three actions, so that there\'s time before the next item comes. Untying is already one, and then two swipes, one for each letter.' },
    ],
  },
  {
    id: 'feather', kind: 'feather', when: '10 December, 19:01', title: 'Feathers',
    slides: [
      { text: 'I wanted random objects that can fall that you shouldn\'t sort. A feather is nice. Just let it float past.', img: 'diary/feathers.jpg' },
      { tag: 'Why', text: 'Adding a pause to the rhythm is what makes the rhythm groovy. Sometimes saying nothing speaks the loudest.' },
      { tag: 'Why', text: 'It also gives a moment to breathe, and to break out of the constant swiping.' },
    ],
  },
  {
    id: 'unstamped', kind: 'unstamped', when: '10 December, 20:50', title: 'Unstamped letters',
    slides: [
      { tag: 'The bigger idea', text: 'At some point I realised I wanted to expand the game with multiple actions. Tap, swipe up, down, right, left, hold, and combinations. I started to explore in those directions.' },
      { text: 'Next up was tap, so I thought of having it take the form of a stamp.' },
      { text: 'If there is a letter that does not have a stamp, you tap once to stamp it, and then you swipe.', img: 'diary/unstamped.jpg' },
    ],
  },
  {
    id: 'flip', kind: 'flip', when: '10 December, 21:14', title: 'This side up',
    slides: [
      { text: 'I wanted to make an item that uses swiping up. What should be up? A box with this side up, of course!' },
      { text: 'You swipe up to turn it around before you swipe it to the right or to the left.', img: 'diary/this-side-up.jpg' },
    ],
  },
  {
    id: 'pair', kind: 'pair', when: '10 December, 21:23', title: 'Stacked letters',
    slides: [
      { text: 'I wanted something where you first swipe in the opposite direction and then the correct one. But why would a post office do that?' },
      { text: 'I tried a forwarding sticker. I liked it because it makes it unique, but it\'s much harder to read than a stack.', img: 'diary/forwarding-sticker.jpg' },
      { text: 'So: two or three letters of different colours that fall together, top one first.', img: 'diary/stacked.jpg' },
      { text: 'Honestly, it works, but it\'s quite boring. Still, it\'s readable and it works, so I kept it.' },
      { tag: 'Also tried', text: 'A heavy mail sack. It was a funny idea, but it really didn\'t work, so I got rid of it.' },
    ],
  },
  {
    id: 'junk', when: '10 December, 21:41', title: 'Junk mail',
    slides: [
      { text: 'What could be a fun item to swipe downwards? Something you don\'t want to sort, and slap it to the floor. So I tried junk mail that crumples to a ball while falling.' },
      { text: 'But it ends up on the floor anyway if you let it fall, so why would the player have to do anything?', img: 'diary/junk-mail.jpg' },
      { tag: 'Cut', text: 'A lot of things in this game are arbitrary, but that one was too arbitrary. It\'s still in the debug menu if you want to try it.' },
    ],
  },
  {
    id: 'look', when: '10 December, 21:49', title: 'Where you look',
    slides: [
      { text: 'The score and the lives used to be at the top of the screen. But the player is looking at the bottom. If you look up, you\'ll miss.' },
      { tag: 'A design rule', text: 'So the score and the stamps moved to the bottom. Everything the player needs to look at should be in the same area of the screen.', img: 'diary/hud-bottom.jpg' },
    ],
  },
  {
    id: 'tutorial', when: '10 December, 22:49', title: 'The tutorial',
    slides: [
      { text: 'When the next item is something new, it drops all the way down, and input is blocked. The player just watches and takes it in.' },
      { text: 'When it lands on the perfect spot, the game goes into super slow-mo, and a hand shows what to do. If you do something else, it doesn\'t move forward. There\'s no way to fail.' },
      { tag: CHANGED, text: 'It started as a small tutorial box with text.', img: 'diary/tutorial-text-box.jpg' },
      { tag: CHANGED, text: 'Then it became icons, with a pointing hand acting out the gesture in the world. Just showing how you\'re supposed to swipe is enough.', img: 'diary/tutorial-before-after.jpg' },
    ],
  },
  {
    id: 'bottle', kind: 'bottle', when: '10 December, 22:59', title: 'Message in a bottle',
    slides: [
      { text: 'When the bundle moved to swiping down, holding needed something new.' },
      { tag: CHANGED, text: 'The first iteration had the bottle sideways, but then the player might think its direction matters. So I made it thick and upright.', img: 'diary/bottle-before-after.jpg' },
    ],
  },
  {
    id: 'night', when: '11 December, 00:00', title: 'Good night',
    slides: [
      { text: 'It was midnight, I had to catch a train to Gothenburg at 6 in the morning, so it was time to get some sleep and call it a day.' },
      { tag: 'The whole evening', timeline: true },
      { tag: 'The morning after', text: 'The dev diary was made on my way to Gothenburg, when I should\'ve been sleeping on the train.' },
      { text: 'It\'s incredible how much you can explore and try once you actually get started.' },
      { text: 'Hopefully now my brain can finally move forward from the thought that swiping left and right would make for a cool phone game.' },
      { text: 'Thanks for playing, and let me know what you think! Feel free to share if you enjoyed it!', share: true },
    ],
  },
];
