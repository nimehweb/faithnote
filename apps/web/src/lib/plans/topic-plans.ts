import type { PlanDayRecord } from '../db/types'

type TopicDay = [refs: string, summary: string, action: string]

export interface TopicPlanDefinition {
  key: string
  title: string
  description: string
  days: TopicDay[]
}

/**
 * The six built-in 7-day topic plans from the original app (baseline index.html `TP`).
 * Kept verbatim so migrated topic plans and the Phase 3 plans screen show the same content.
 */
export const TOPIC_PLANS: Record<string, TopicPlanDefinition> = {
  faith: {
    key: 'faith',
    title: 'Faith',
    description: 'Trust God’s word and walk by faith',
    days: [
      ['Hebrews 11:1; Romans 10:17', 'Faith is confidence in what God has said, and it grows as you hear his word. Start small and let his word shape what you trust.', 'Read Hebrews 11:1-6 slowly, then write one promise of God you will trust today.'],
      ['Mark 11:22-24; Matthew 17:20', 'You do not need huge faith, only faith in a great God. Even a mustard seed moves mountains when God is in it.', 'Name one mountain in your life and pray about it in faith for five minutes.'],
      ['James 2:14-17; James 1:6', 'Real faith shows up in what you do. Trust God, then take the next obedient step.', 'Do one practical act today that matches what you are praying for.'],
      ['Romans 4:18-21; Genesis 15:5-6', 'Abraham believed God even when it made no sense. God is able to do what he has promised.', 'Write down a promise you are waiting on and thank God that he is faithful.'],
      ['Matthew 14:28-31; Psalm 56:3', 'Peter walked on water until he looked at the storm. Keep your eyes on Jesus, not the wind.', 'When worry comes today, say out loud: Lord, I trust you.'],
      ['Hebrews 11:7-12; Hebrews 11:32-34', 'The people of faith were ordinary people who trusted an extraordinary God.', 'Tell one person about a time God came through for you.'],
      ['Hebrews 12:1-2; 2 Corinthians 5:7', 'Keep running. Faith is a daily walk, not a single moment.', 'Write a short prayer asking God to grow your faith and save it in a note.'],
    ],
  },
  peace: {
    key: 'peace',
    title: 'Peace',
    description: 'Let Christ’s peace guard your heart',
    days: [
      ['John 14:27; Philippians 4:6-7', 'Christ’s peace is different from the world’s peace. It guards your heart even when things are not calm.', 'Bring one worry to God in prayer and leave it with him.'],
      ['Isaiah 26:3; Psalm 4:8', 'Peace comes when your mind rests on God. Where your thoughts stay is where your peace is.', 'Spend five quiet minutes without your phone, thinking about one verse.'],
      ['Matthew 11:28-30; Psalm 23:1-4', 'Jesus invites the weary to rest. He does not ask you to carry everything alone.', 'Write down what is weighing on you and give each item to Jesus.'],
      ['Colossians 3:15; Romans 12:18', 'Let Christ’s peace rule your heart, and as far as it depends on you, live at peace with everyone.', 'Reach out to one person to make peace or to say something kind.'],
      ['Psalm 46:1-3; Mark 4:37-41', 'Jesus is in the boat with you. He can speak peace over any storm.', 'In a stressful moment today, pause and pray: Jesus, be still in me.'],
      ['John 16:33; 2 Thessalonians 3:16', 'You will have trouble, but Jesus has overcome the world. His peace is a gift in the middle of it.', 'Thank God for three things that are going well.'],
      ['Numbers 6:24-26; Psalm 29:11', 'May the Lord give you peace in every season. He blesses his people with peace.', 'Pray this blessing over yourself and over one other person.'],
    ],
  },
  mercy: {
    key: 'mercy',
    title: 'Mercy',
    description: 'Receive God’s mercy and give it away',
    days: [
      ['Lamentations 3:22-23; Psalm 103:8-12', 'God’s mercies are new every morning. He does not treat us as our sins deserve.', 'Thank God for one mercy you received this week.'],
      ['Ephesians 2:4-5; Titus 3:5', 'We are saved by mercy, not by our own works.', 'Write a short prayer thanking God for the mercy that saved you.'],
      ['Luke 6:36; Matthew 5:7', 'Receiving mercy teaches us to give it. Blessed are the merciful.', 'Show mercy to someone today who might not deserve it.'],
      ['Luke 15:20-24; Psalm 51:1-2', 'The father ran to meet his son. God runs toward the one who returns.', 'Confess anything on your heart and receive his forgiveness.'],
      ['Micah 6:8; James 2:13', 'God asks us to love mercy. Mercy triumphs over judgment.', 'Choose to give someone the benefit of the doubt today.'],
      ['Hebrews 4:14-16; Psalm 86:15', 'Because of Jesus we can come to God’s throne with confidence and find mercy and grace.', 'Bring one struggle to God honestly in prayer.'],
      ['Matthew 18:21-35; Colossians 3:12-13', 'We have been forgiven much, so we forgive freely.', 'Pray for someone who hurt you.'],
    ],
  },
  hope: {
    key: 'hope',
    title: 'Hope',
    description: 'Anchor your soul in God’s promises',
    days: [
      ['Romans 15:13; Jeremiah 29:11', 'The God of hope fills you with joy and peace as you trust in him.', 'Write down one thing you are hoping God will do.'],
      ['Psalm 42:5; Lamentations 3:21-24', 'When your soul is downcast, speak to it. Put your hope in God.', 'Tell your soul out loud what God has done for you.'],
      ['Romans 5:3-5; James 1:2-4', 'Hard times build endurance and character, and character builds hope.', 'Thank God for something he is teaching you through a difficulty.'],
      ['Hebrews 6:17-19; Titus 2:13', 'Hope is an anchor for the soul. Our hope is secure in Jesus.', 'Write a verse in a note to remember when you feel unsure.'],
      ['Isaiah 40:28-31; Psalm 130:5', 'Those who wait on the Lord renew their strength.', 'Wait quietly before God for five minutes and pray only: Lord, I trust you.'],
      ['1 Peter 1:3-5; Romans 8:24-25', 'We have a living hope through the resurrection of Jesus.', 'Encourage someone today with a message of hope.'],
      ['Psalm 71:14; Proverbs 23:18', 'There is a future for you, and your hope will not be cut off.', 'Pray for a person who feels hopeless.'],
    ],
  },
  gratitude: {
    key: 'gratitude',
    title: 'Gratitude',
    description: 'Give thanks in every season',
    days: [
      ['1 Thessalonians 5:16-18; Psalm 100:4', 'Give thanks in all circumstances. Gratitude opens the door to God’s presence.', 'Write ten things you are thankful for.'],
      ['Psalm 103:1-5; Psalm 136:1', 'Do not forget all his benefits. His love endures forever.', 'Thank God for your health, your home and the people in your life.'],
      ['Colossians 3:15-17; Philippians 4:6', 'Let gratitude fill your words and your actions.', 'Thank three people today, in person or by message.'],
      ['Luke 17:11-19', 'One of the ten came back to say thank you. Be the one who comes back.', 'Tell Jesus thank you for something he has done in your life.'],
      ['Psalm 107:1; Psalm 118:24', 'Today is a gift. Rejoice and be glad in it.', 'Notice and thank God for small things around you today.'],
      ['2 Corinthians 9:15; James 1:17', 'Every good gift comes from above. Thank God for his indescribable gift.', 'Give something small to someone in need as thanks to God.'],
      ['Psalm 95:1-3; Hebrews 13:15', 'Offer a sacrifice of praise, the fruit of lips that confess his name.', 'Sing or speak a song of thanks to God.'],
    ],
  },
  forgiveness: {
    key: 'forgiveness',
    title: 'Forgiveness',
    description: 'Receive it, then give it',
    days: [
      ['Colossians 3:13; Ephesians 4:31-32', 'Forgive as the Lord forgave you. Bitterness hurts you more than the one who offended you.', 'Write the name of one person you need to forgive.'],
      ['Matthew 6:12-15; Mark 11:25', 'Forgiveness is part of prayer. Release what you are holding against others.', 'Pray for that person by name and release them to God.'],
      ['Psalm 32:1-5; 1 John 1:9', 'When we confess, God forgives and cleanses.', 'Confess one thing to God honestly.'],
      ['Luke 23:33-34; Acts 7:59-60', 'Jesus and Stephen forgave even while suffering. Forgiveness is possible by grace.', 'Ask God to help you forgive what feels impossible.'],
      ['Genesis 50:15-21; Romans 12:17-21', 'Joseph forgave his brothers. God can turn what was meant for evil into good.', 'If it is safe, do something kind for someone who has wronged you.'],
      ['Matthew 5:23-24; James 5:16', 'If you have hurt someone, make it right. Healing comes through honest confession.', 'Send an apology message you owe someone.'],
      ['Isaiah 43:25; Micah 7:18-19', 'God removes our sins and remembers them no more. Walk in freedom.', 'Thank God that you are forgiven and let go of one past mistake.'],
    ],
  },
}

export function topicPlanDays(key: string): PlanDayRecord[] | null {
  const plan = TOPIC_PLANS[key]
  if (!plan) return null
  return plan.days.map(([ref, summary, action], index) => ({
    title: `Day ${index + 1}`,
    ref,
    summary,
    action,
  }))
}
