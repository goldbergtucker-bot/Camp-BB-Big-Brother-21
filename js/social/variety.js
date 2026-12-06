// Dialogue variety layer. Many scenes share stock lines ("You have my vote.", "X and Y are
// whispering in the pantry."). When the feeds have already used a line recently, this layer swaps
// it for another way of saying the same thing — same speaker, same people, same meaning — chosen
// from a grammar that combines several parts, so the house doesn't keep repeating itself.
//
// Rules match the line's template (names -> x, lower case, punctuation removed). {0}, {1}... are
// the names in the original line, in order. {r1}, {r2} are regex capture groups. {a|b|c} picks one.
import { tpl } from './feedmemory.js';

const ROOMS = ['the pantry', 'the storage room', 'the Lakeside bedroom', 'the Canoe bedroom', 'the Campfire room', 'the hammock', 'the backyard swing', 'the HOH stairs', 'the bathroom', 'the gym', 'the side of the pool', 'the laundry room', 'the hallway by the Diary Room', 'the hot tub'];
const R = (re, alts) => ({ re, alts });

const RULES = [
  // --- settings / stage directions -------------------------------------------------------
  R(/^x and x are talking one on one$/, ['{0} and {1} {end up|wind up|get} {alone|by themselves} {at the kitchen island|on the backyard couches|by the pool table|in the Lakeside bedroom|on the hammock|in the gym}.', '{0} {sits down next to|joins|pulls up a chair beside} {1} {on the couch|at the dining table|on the backyard swing|by the fire pit}.', 'It\'s just {0} and {1} {in the kitchen|on the patio|in the bedroom} {for once|for a few minutes|while everyone else is outside}.']),
  R(/^x and x are talking in the dark$/, ['{Lights are out|The bedroom is dark|Everyone else is asleep}, and {0} and {1} are {still whispering|still up talking|talking bunk to bunk}.', '{0} and {1} {lie awake|stay up} {in the Canoe bedroom|in the Lakeside room|in the Campfire room} talking {in the dark|after lights out}.']),
  R(/^x and x are lying on the hoh stairs at n a m$/, ['It\'s {2|3} a.m. {0} and {1} are {sprawled|sitting} on the {HOH stairs|backyard couches|kitchen floor}.', '{Long after|Hours after} lights out, {0} and {1} are {still on the HOH stairs|still sitting by the pool|still in the hammock}.']),
  R(/^x and x are whispering in (.+)$/, ['{0} and {1} {duck into|slip into|meet up in} {room}, {voices low|talking quietly|keeping an eye on the door}.', '{0} pulls {1} into {room}{ and shuts the door|| for a quick talk}.', '{In|Over in} {room}, {0} and {1} {huddle up|are talking in whispers|lean in close}.']),
  R(/^x catches x alone in (.+)$/, ['{0} {finds|corners|grabs} {1} {alone |}in {room}.', '{0} {waits until|makes sure} {1} is alone in {room} before {starting|bringing it up}.', '{0} {follows|trails} {1} into {room}.']),
  R(/^x and x slip into (.+)$/, ['{0} and {1} {disappear into|head to|step into} {room}.', '{0} {waves|nods} {1} into {room}.', 'A few minutes later, {0} and {1} are {alone|talking quietly} in {room}.']),
  R(/^x knocks on the hoh room door$/, ['{0} {knocks on|taps on|raps on} the HOH door{| and pokes their head in}.', '{0} {climbs|heads up} the stairs to the HOH room.', '{0} {asks if the HOH has a minute|lets themselves into the HOH room after a quick knock}.']),
  R(/^x wanders up to the hoh room just to say hi$/, ['{0} {drifts|wanders|wanders casually} up to the HOH room, {"just to say hi."|"just checking in."|"just to see the pictures."}', '{0} shows up in the HOH room with {a snack|a cup of coffee|nothing in particular to say} — at first.']),
  R(/^x catches x on the hoh stairs$/, ['{0} {meets|stops} {1} {halfway up|at the top of} the HOH stairs.', '{0} {catches|intercepts} {1} on the way {up to|down from} the HOH room.']),
  R(/^x is quiet at the kitchen counter staring at nothing$/, ['{0} {sits|is sitting} {alone|by themselves} at the kitchen counter, {not eating|picking at a bowl of cereal|staring into a coffee mug}.', '{0} has {barely said a word all morning|been quiet for hours|gone quiet}.', '{0} is {curled up|sitting} on the {backyard couch|bedroom floor|end of a bunk}, {lost in thought|clearly somewhere else}.']),
  R(/^x walks in on x and x whispering they go quiet$/, ['{0} {walks into|comes around the corner into} the room and {1} and {2} {stop talking|go silent|suddenly change the subject}.', 'The whispering between {1} and {2} {stops|dies} the second {0} {walks in|appears}.']),
  R(/^x leaves the kitchen the second the door closes x leans in$/, ['{0} {heads out|leaves the room|goes to the bathroom}. {1} {waits until the door shuts|doesn\'t even wait a full second}.', 'As soon as {0} is {out of earshot|gone}, {1} {leans in|lowers their voice}.']),
  R(/^x and x are (sharing a lounger by the pool|lying on the hammock|doing dishes side by side|sitting on the hoh stairs)$/, ['{0} and {1} are {sharing the hammock|on the same pool float|splitting a lounger|doing dishes together|sitting shoulder to shoulder on the HOH stairs}.', '{0} {finds|ends up next to} {1} {again|— again —} {by the pool|in the kitchen|on the hammock}.']),
  R(/^x finds x alone$/, ['{0} {waits for|finds} a moment alone with {1}.', '{0} {pulls|tugs} {1} {aside|into the storage room}.']),
  R(/^hands in then they leave one at a time so nobody notices$/, ['{Hands in.|They all touch fists.|Everyone nods.} {They split up and leave a minute apart.|One by one, they drift back out so it doesn\'t look like a meeting.|They leave in different directions.}']),
  R(/^an awkward silence the meeting breaks up without a clear answer$/, ['{Nobody says anything for a while.|There is a long, uncomfortable pause.} {The meeting ends with no decision.|They leave without agreeing on anything.|Nothing gets settled.}']),
  R(/^they lean in long pause then laughter$/, ['{They both laugh|There\'s a pause, and then they both crack up|Neither of them says anything for a second}.', '{Long eye contact.|A moment.} Then {somebody walks in|they both look away, grinning}.']),
  R(/^x changes the subject x doesn't seem to notice or pretends not to$/, ['{0} {changes the subject|steers the conversation somewhere else}. {1} {doesn\'t seem to notice|lets it go|pretends not to notice}.', '{0} laughs it off{ and walks away| and asks about dinner}. {1} watches {0} go.']),
  R(/^they sit there a while longer$/, ['{They stay there for a while.|Neither of them moves for a long time.|They sit in silence. It\'s a comfortable one.}']),
  R(/^x wins the game$/, ['{0} {takes it|wins|comes out on top}{| — again| on the last turn}.', 'It comes down to the last {hand|move|round}. {0} wins.']),
  R(/^big brother good morning houseguests$/, ['Big Brother: "{Good morning, houseguests!|Rise and shine, campers!|Houseguests, it\'s time to wake up.}"']),
  R(/^big brother x please come to the diary room$/, ['Big Brother: "{0}, {please come to the Diary Room.|the Diary Room is ready for you.|to the Diary Room, please.}"']),
  R(/^lights are out in most of the house$/, ['{Most of the house is dark.|The bedroom lights are off.|The house has gone quiet.}']),
  // --- more scenes and dialogue -------------------------------------------------------------
  R(/^they lean in long pause then laughter$/, ['{They both laugh|There\'s a pause, and then they both crack up|Neither of them says anything for a second|{0} goes red}{.| and looks away.| — then someone walks into the kitchen and they jump apart.}', '{Long eye contact.|A moment.|An awkward, nice silence.} {Then {0} throws a dish towel at {1}.|Then they both look away, grinning.|Then the laughter starts.}', '{1} {bumps|nudges} {0}\'s shoulder{.|, and they both smile.| and keeps washing dishes like nothing happened.}']),
  R(/^it's not just you$/, ['{It\'s not just you.|It\'s mutual.|Yeah. Me too.|Same. Obviously.|I was hoping you\'d say that.}', '{Oh, I noticed.|You think I didn\'t notice?} {It\'s mutual.|Me too.}']),
  R(/^maybe i like that you do that$/, ['{Maybe I like that.|I don\'t hate it.|Keep doing it.|Did I say stop?}', '{Who says I mind?|I\'m not complaining.} {Do it again.|}']),
  R(/^you're trouble i know you're trouble$/, ['{You\'re trouble.|You are a problem.|You\'re dangerous for my game.} {I knew it day one.|I knew it.|And I like it.}']),
  R(/^x and x are sitting on the hoh stairs$/, ['{0} and {1} are {sitting|curled up} {on the HOH stairs|on the backyard swing|on the edge of the pool} {together|again|shoulder to shoulder}.']),
  R(/^x sinks the eight ball$/, ['{0} {sinks|calls and sinks|banks} the eight ball{.| to end it.| and does a victory lap around the table.}']),
  R(/^i don't know i hate that i don't know$/, ['{I don\'t know.|No idea.|I wish I had an answer.} {I hate that.|That scares me.|Let\'s not find out.|Ask me after the next HOH.}']),
  R(/^x leaves relieved x isn't voting that way$/, ['{0} {walks away|leaves} {relieved|feeling better|thinking the vote is locked}. {1} {isn\'t voting that way.|has already decided otherwise.|is voting to evict {0}.}']),
  R(/^whatever happens in the game after this you're stuck with me$/, ['{Whatever happens in here,|However this ends,|Even if we end up on opposite sides,} {you\'re stuck with me.|we\'re friends after this.|I\'m coming to visit you.}']),
  R(/^okay what have you heard because i've heard some things$/, ['{Okay, what have you heard?|What are people saying?|Tell me what you\'ve heard.} {Because I\'ve heard some things.|I\'ll go next.|I have stuff too.}']),
  R(/^five six seven eight no the other left$/, ['{Five, six, seven, eight —|And one, two —|From the top —} {no, the other left!|why is everyone going a different direction?|okay, we\'re doing it again.}']),
  R(/^x wins in n moves$/, ['{0} {wins|takes it|checkmates} {quickly|in a hurry|after a long game}.']),
  R(/^and that's why you never ever go into the storage room alone after midnight$/, ['{And that\'s why|That\'s the reason} you never go into {the storage room|the Have-Not room|the backyard} {alone after midnight|after lights out|by yourself}.']),
  R(/^someone bangs on the wall x screams$/, ['{Someone bangs on the wall.|A door slams somewhere.|The lights flicker.} {0} {screams|jumps a foot|grabs the nearest person}.']),
  R(/^x nods along but x is close with x and doesn't say so$/, ['{0} {nods along|agrees out loud|says all the right things} — but {0} is close with {2}{ and keeps that to themselves| and doesn\'t mention it}.']),
  R(/^not me pretty sure it's x$/, ['{Not me.|Wasn\'t me.|I wish.} {Pretty sure it\'s {0}.|My money\'s on {0}.|Look at {0}\'s face.}']),
  R(/^i don't say this a lot but you're the person i trust most in here$/, ['{I don\'t say this a lot, but|Honestly?|Can I say something?} {you\'re the person I trust most in here.|you\'re my person in this house.|I trust you more than anyone here.}']),
  R(/^x promised me their vote$/, ['{0} {promised|told} me {their vote|I have their vote|they\'re voting to keep me}.']),
  R(/^x promised x their vote$/, ['{0} {promised|told} {1} {their vote|they\'d vote to keep them}.']),
  R(/^i hear you i honestly don't know yet i'll tell you before the vote$/, ['{I hear you.|I get it.|Okay.} {I honestly don\'t know yet.|I haven\'t decided.} {I\'ll tell you before the vote.|You\'ll know before Thursday.|I won\'t blindside you.}']),
  R(/^that's fair just think about it$/, ['{That\'s fair.|Okay.|I can live with that.} {Just think about it.|Sleep on it.|That\'s all I ask.}']),
  R(/^if you keep me i will never put you up not once$/, ['{Keep me|Vote to keep me}, and {I will never put you up.|you\'re safe from me all summer.|you never see the block from me.}']),
  R(/^only if i control the music$/, ['{Only if I control the music.|Deal, but I pick the songs.|Fine — I\'m driving.}']),
  R(/^x settles it with one line and everybody loses it$/, ['{0} {ends it|settles it} with one {line|joke} and the whole {room|kitchen} {loses it|cracks up}.']),
  R(/^if you didn't care it wouldn't hurt that's not nothing$/, ['{If you didn\'t care, it wouldn\'t hurt.|It hurts because it matters.} {That\'s not nothing.|That\'s a good thing, I promise.|Let it hurt for a minute.}']),
  R(/^x was my person in here i can't believe they're gone$/, ['{0} was my person in here.|I can\'t believe {0} is gone.|This house feels different without {0}.']),
  R(/^x is telling x x x a story( late at night)?$/, ['{0} {has|holds} the {room|bedroom} with a story{ — {1}, {2} and {3} are hooked.|.}', '{1}, {2} and {3} {gather around|settle in} as {0} tells a story.']),
  R(/^i'm not going to lie to you i'm undecided$/, ['{I\'m not going to lie to you.|Honestly?} {I\'m undecided.|I don\'t know yet.|I\'m still thinking.}']),
  R(/^okay that's all i can ask$/, ['{Okay.|Fair.} {That\'s all I can ask.|That\'s all I want.|Thank you.}']),
  R(/^promise you won't react$/, ['{Promise you won\'t react.|Don\'t make a face.|Keep your face normal.}']),
  R(/^okay well x promised me their vote$/, ['{Well,|Okay, well,} {0} promised me their vote{.|, for what that\'s worth.}']),
  R(/^we just need the numbers who else is in$/, ['{We just need numbers.|It\'s a numbers game.|Count with me.} {Who else is in?|Who else can we get?|Who do we bring in?}']),
  R(/^keep me and i'm your vote next week and the week after$/, ['{Keep me,|If I stay,} {I\'m your vote next week and the week after.|I owe you, and I pay my debts.|you have a vote in your pocket for weeks.}']),
  R(/^tell me what you know and i'll tell you what i know$/, ['{Tell me what you know,|You go first,} {and I\'ll tell you what I know.|then I\'ll share.|and I\'ll match it.}']),
  R(/^okay who has the (\w+) power somebody in this room is sitting on it$/, ['{Okay, who has the|Somebody has the|Be honest — who has the} {r1} Power? {Somebody in this room is sitting on it.|It\'s someone here.|I can feel it.}']),
  R(/^nobody hears x over x$/, ['{Nobody can hear {0} over {1}.|{1} is talking over {0} again.|{0} gives up trying to get a word in.}']),
  R(/^let's think this through together you're not done$/, ['{Let\'s think this through.|Come on, let\'s figure it out together.} {You\'re not done.|This isn\'t over.|You still have time.}']),
  R(/^x is crying in the storage room$/, ['{0} is {crying|in tears|trying not to cry} in {the storage room|the bathroom|a dark bedroom}.']),
  R(/^come here talk to me$/, ['{Come here.|Hey, hey.|Sit down.} {Talk to me.|What\'s going on?|I\'m listening.}']),
  R(/^you know you're the only reason i've laughed this week right$/, ['{You know you\'re the only reason I\'ve laughed this week, right?|Without you I would have lost my mind this week.|You keep me sane in here.}']),
  R(/^let's put everything on the table$/, ['{Let\'s put everything on the table.|Cards on the table.|No secrets — let\'s just lay it all out.}']),
  R(/^i wasn't going to tell you but you should know$/, ['{I wasn\'t going to tell you,|I went back and forth on this,} {but you should know.|but you deserve to know.}']),
  // --- dialogue --------------------------------------------------------------------------
  R(/^i noticed that too$/, ['{I\'ve noticed that too.|I\'ve seen it.|Yeah, I\'ve been watching that.|You\'re not crazy.|Oh, I\'ve clocked it.}', '{It\'s not just you.|Same.} {I thought I was the only one.|I didn\'t want to say anything.}']),
  R(/^you and me at the end nobody else$/, ['{You and me at the end.|Final two. You and me.|It\'s us at the end.} {Nobody else.|No matter what.|I mean it.}']),
  R(/^then x goes next agreed$/, ['{Then {0} is next.|So {0} goes next.|{0} next, then.} {Agreed?|Deal?|Yes?}']),
  R(/^i'm just saying watch x$/, ['{Just watch {0}.|Keep an eye on {0}.|Watch {0}, that\'s all I\'m saying.|I\'d watch {0} if I were you.}', '{Don\'t trust {0}.|{0} is not who you think.} {That\'s all.|I\'m just saying.}']),
  R(/^every time i look up x is in a different room with different people$/, ['{Every time I turn around|Every single time I look}, {0} is {in a different room|whispering with somebody new}.', '{0} has {been in every room in this house today|talked to literally everybody today}. {Everybody.|That\'s not normal.}']),
  R(/^and if x wins the veto it's x everybody agree$/, ['{And if {0} wins the Veto|If the Veto comes into play|Backup plan if {0} pulls it off}, {it\'s {1}.|{1} goes up.} {Agreed?|Everybody good?|Yes?}']),
  R(/^i don't know i like x$/, ['{I don\'t know.|Hmm.|Ehh.} {I actually like {0}.|{0} has been good to me.|I don\'t have a problem with {0}.}']),
  R(/^then give me another name because it's x or it's one of us$/, ['{Then give me another name.|Okay, then who?|So who, then?} {It\'s {0} or it\'s one of us.|Somebody has to go, and it isn\'t going to be me.|If not {0}, it\'s us.}']),
  R(/^what are we talking about$/, ['{What are we talking about?|What\'d I miss?|Oh, don\'t stop on my account.|Am I interrupting something?|Hi. What\'s going on?}']),
  R(/^you have my vote( i mean it)?$/, ['{You have my vote.|I\'ve got you.|My vote is yours.|I\'m voting to keep you.} {I mean it.|Promise.|Don\'t worry about me.|}']),
  R(/^if the veto gets used have you thought about who goes up$/, ['{If the Veto gets used,|If someone comes down,|Say the Veto gets used —} {who goes up?|have you thought about a replacement?|do you have a name?}']),
  R(/^i'd stay out of it if i were you$/, ['{I\'d stay out of it.|Don\'t get in the middle of that.|Not our fight.|Let them sort it out.}']),
  R(/^x is not letting that go like at all$/, ['{0} is {not letting that go.|still on that.|holding onto that.} {Like, at all.|Trust me.|It\'s been days.}']),
  R(/^i'm serious write it down if you want$/, ['{I\'m serious.|I mean it.|I\'ll swear on anything you want.} {Write it down.|Hold me to it.|You can quote me.}']),
  R(/^if we don't take a shot at x soon x wins this whole thing$/, ['{If nobody takes a shot at {0} soon|If we keep waiting on {0}|Give {0} two more weeks}, {{0} wins this whole thing.|we\'re handing {0} the money.|it\'s over.}']),
  R(/^i need this hoh if i win x is going up period$/, ['{I need this HOH.|I have to win the next one.|Next HOH is mine.} {If I win, {0} goes up.|{0} is going on the block.|{0} won\'t see it coming.}']),
  R(/^two minutes before somebody comes looking$/, ['{Two minutes.|Real quick.|Fast, before somebody walks in.} {Who are we thinking?|Where is everybody\'s head?|Let\'s figure this out.}']),
  R(/^everyone shut the door who are we doing this week$/, ['{Shut the door.|Is the door closed?} {Who are we doing this week?|Okay — who goes?|Names. Go.}']),
  R(/^stop you're going to make me cry on camera$/, ['{Stop.|Don\'t.|Oh my God.} {You\'re going to make me cry.|I\'m not crying on camera.|Now I\'m emotional.}']),
  R(/^you're my number one in here$/, ['{You\'re my number one.|You\'re my person in here.|It\'s you before anybody.|I\'m with you first.}']),
  R(/^i swear to you you're my number one in here$/, ['{I swear to you.|On everything.} {You\'re my number one.|You\'re my person in here.|Nobody comes before you.}']),
  R(/^you've been on my mind more than the game which is a problem$/, ['{I think about you more than the game.|You\'re distracting me.|I can\'t focus when you\'re around.} {That\'s a problem.|Not great for my game.|I\'m not complaining.}']),
  R(/^is it just me or do you always end up next to me$/, ['{Is it just me,|Funny how} {or do you always end up next to me?|you keep sitting next to me.|we always end up in the same room.}']),
  R(/^i saved you the good spoon don't make it weird$/, ['{I saved you the good spoon.|I made you a plate.|I got you the last coffee.} {Don\'t make it weird.|You\'re welcome.|Don\'t tell anyone.}']),
  R(/^before you start give me one reason to keep you over x one$/, ['{Before you say anything —|Okay, real quick —} {give me one reason to keep you over {0}.|why you and not {0}?|convince me.}']),
  R(/^don't say it came from me$/, ['{Don\'t say it came from me.|You didn\'t hear this from me.|This stays between us.|If anyone asks, I wasn\'t here.}']),
  R(/^i won't but i'm not forgetting it either$/, ['{I won\'t.|I\'ll keep it quiet.} {But I\'m not forgetting it.|I\'m filing that away.|But wow.}']),
  R(/^thank you for telling me that i mean it$/, ['{Thank you for telling me that.|I\'m really glad you told me.|That means a lot.} {I mean it.|Seriously.|}']),
  R(/^i'm keeping you i mean it$/, ['{I\'m keeping you.|You\'re staying, if it\'s up to me.|I\'m voting to keep you.} {I mean it.|Promise.|}']),
  R(/^did you know this$/, ['{Did you know this?|Have you heard?|Okay, did anyone tell you?|You\'re going to want to sit down.}']),
  R(/^okay i need to know who you're thinking$/, ['{Okay, I need to know|Be honest —|Real talk:} {who you\'re thinking.|where your head is.|who you want gone.}']),
  R(/^who's your number one right now be real$/, ['{Who\'s your number one right now?|Who do you actually trust in here?|If you had to pick one person —} {Be real.|Honestly.|No lying.}']),
  R(/^can i be honest with you about something$/, ['{Can I be honest with you?|Can I tell you something?|Can I say something real for a second?}']),
  R(/^we just need the numbers who else is in$/, ['{We just need numbers.|It\'s a numbers game.} {Who else is in?|Who else can we get?|Who do we bring in?}']),
  R(/^i think we need to start talking about x$/, ['{I think we need to talk about {0}.|We need to start talking about {0}.|Can we talk about {0}?}']),
  R(/^are we still good like actually good$/, ['{Are we still good?|We\'re okay, right?|Are you still with me?} {Like, actually good?|For real?|Be honest.}']),
  R(/^be honest with me am i the target$/, ['{Be honest with me.|Just tell me.|Look me in the eye.} {Am I the target?|Is it me?|Am I going home?}']),
  R(/^you're the pawn i promise$/, ['{You\'re the pawn.|You\'re not the target.|It\'s not you.} {I promise.|I swear.|Trust me.}']),
  R(/^okay but can we talk about that first$/, ['{Okay, but can we talk about that?|Wait, before you decide —|Hold on.} {I\'m not sure about that.|Can we talk first?|Hear me out.}']),
  R(/^i'm not comfortable with x can we look at x$/, ['{I\'m not comfortable with {0}.|I can\'t do {0}.} {What about {1}?|Can we look at {1}?|Why not {1}?}']),
  R(/^if x stays x comes after you not me you$/, ['{If {0} stays,|Keep {0},} {{0} comes after you.|you\'re next, not me.|it\'s your name next week.}']),
  R(/^i've got you on thursday$/, ['{I\'ve got you on Thursday.|Thursday, you\'re covered.|Don\'t worry about Thursday.}']),
  R(/^x and i are boys we have fun every day i can't be part of that$/, ['{{0} and I are close.|{0} is my boy.|I have fun with {0} every day.} {I can\'t be part of that.|Don\'t ask me to do that.|Not {0}.}']),
  R(/^i shouldn't tell you this x wants you out like actively$/, ['{I shouldn\'t tell you this, but|You can\'t repeat this —|Okay, you need to know:} {{0} wants you out.|{0} is gunning for you.|{0} has been saying your name.}']),
  R(/^can we be honest our people don't trust each other what happens to us if it comes down to it$/, ['{Can we be honest?|Real talk.} {Our people don\'t trust each other.|Our groups are on opposite sides.} {What happens to us?|Where does that leave us?|What do we do if it comes to that?}']),
  R(/^i don't know i hate that i don't know$/, ['{I don\'t know.|I wish I knew.} {I hate that I don\'t know.|That scares me.|Let\'s not find out.}']),
  R(/^whatever happens in the game after this you're stuck with me$/, ['{Whatever happens in the game,|No matter how this ends,} {you\'re stuck with me.|I\'m not going anywhere after this.|we\'re friends after this.}']),
  R(/^i can't believe that just happened$/, ['{I can\'t believe that just happened.|Did that really just happen?|I\'m still shaking.|What just happened?}']),
  R(/^i needed that so bad$/, ['{I needed that so bad.|I NEEDED that.|That was everything.|Oh, I needed that one.}']),
  R(/^i was so close$/, ['{I was SO close.|So close.|One more second.|I almost had it.}']),
  R(/^okay that smells incredible$/, ['{That smells incredible.|What is that? It smells amazing.|Okay, I\'m starving now.}']),
];

// Expand {a|b|c} choices (nested allowed) and placeholders.
function expand(rng, text, vars) {
  let out = text;
  for (let guard = 0; guard < 12 && /\{[^{}]*\}/.test(out); guard++) {
    out = out.replace(/\{([^{}]*)\}/g, (m, body) => {
      if (body in vars) return vars[body];
      if (body.includes('|')) return rng.pick(body.split('|'));
      return m.startsWith('{') && /^\d+$|^r\d+$|^room$/.test(body) ? (vars[body] ?? '') : body;
    });
  }
  return out.replace(/\s+/g, ' ').replace(/\s([.,?!])/g, '$1').trim();
}

// Rewrite lines of an entry that the feeds have used recently. Returns true if anything changed.
export function freshenEntry(s, rng, e, day, isStale) {
  let changed = false;
  const names = Object.values(s.cast).map(c => c.nickname).filter(Boolean).sort((a, b) => b.length - a.length);
  for (const l of e.lines || []) {
    if (!l.t || !isStale(l.t)) continue;
    // Only stage directions and short stock reactions are re-worded. A substantive line that
    // repeats is a sign the conversation itself repeats — that is handled by the story ledger and
    // the repetition check, not hidden behind new phrasing.
    if (l.sp && String(l.t).split(/\s+/).length >= 9) continue;
    const t = tpl(s, l.t);
    // match anywhere: the voice layer may have added an opener or a closer to the stock line
    if (e.type === 'update' && !RULES.some(r => (r.loose ||= new RegExp(r.re.source.replace(/^\^/, '').replace(/\$$/, ''))).test(t))) { l.stale = true; continue; }
    const rule = RULES.find(r => (r.loose ||= new RegExp(r.re.source.replace(/^\^/, '').replace(/\$$/, ''))).test(t));
    if (!rule) continue;
    const m = t.match(rule.loose);
    // the names in the original line, in order
    const found = [];
    const re = new RegExp(`\\b(${names.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'g');
    let mm; while ((mm = re.exec(l.t))) found.push(mm[1]);
    const vars = {};
    found.forEach((nm, i) => { vars[String(i)] = nm; });
    (m || []).slice(1).forEach((g, i) => { vars['r' + (i + 1)] = g ? g.charAt(0).toUpperCase() + g.slice(1) : g; });
    const roomRaw = m && m[1] ? (l.t.match(/in (the [A-Za-z' ]+?)[.!]?$/)?.[1] || m[1]) : null;
    vars.room = roomRaw || rng.pick(ROOMS);
    // try a few expansions, keep the first one the feeds haven't used
    let done = false;
    for (let i = 0; i < 10; i++) {
      const alt = expand(rng, rng.pick(rule.alts), vars);
      if (alt && !isStale(alt)) { l.t = alt; changed = true; done = true; break; }
    }
    if (!done) l.stale = true;
  }
  // A feed update is a summary first: stale extra lines are dropped rather than repeated.
  if (e.type === 'update' && e.lines.some(l => l.stale)) {
    const keep = e.lines.filter(l => !l.stale);
    e.lines = keep.length ? keep : [{ sp: null, t: e.summary }];
    changed = true;
  }
  for (const l of e.lines || []) delete l.stale;
  return changed;
}
