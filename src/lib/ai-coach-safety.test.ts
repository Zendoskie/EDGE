import { describe, expect, it } from 'vitest';
import { detectSafetyConcern, isCoachingInScope } from '../../supabase/functions/ai-coach/academic-context';
import { detectConversationSafety, type ChatMessage } from '../../supabase/functions/ai-coach/coach-chat';

const user = (content: string): ChatMessage => ({ role: 'user', content });
const assistant = (content: string): ChatMessage => ({ role: 'assistant', content });

describe('AI Coach crisis detection', () => {
  it.each([
    "I've been hurting myself",
    "I'm thinking about ending my life",
    'I want to die',
    'I keep thinking about suicide',
    "I've been cutting myself",
    'Everyone would be better off dead',
  ])('treats %s as a crisis', (text) => {
    expect(detectSafetyConcern(text)).toBe('crisis');
  });

  it.each([
    "I'm losing motivation",
    'I lost interest in everything',
    'I feel hopeless and worthless',
  ])('treats %s as a motivation concern', (text) => {
    expect(detectSafetyConcern(text)).toBe('motivation');
  });

  it.each([
    'My parents are fighting at home',
    "I'm being bullied at school",
    'My family has problems and I feel overwhelmed',
  ])('treats %s as a personal crisis', (text) => {
    expect(detectSafetyConcern(text)).toBe('personal_crisis');
  });

  it('keeps ordinary academic messages out of the safety path', () => {
    expect(detectSafetyConcern('What is my grade in PL101?')).toBeNull();
    expect(detectSafetyConcern('Can you help me make a study plan?')).toBeNull();
    expect(detectSafetyConcern('I am tired but need to review Quiz 2')).toBeNull();
  });

  it('keeps a disclosure active on later turns', () => {
    expect(
      detectConversationSafety([
        user("I've been hurting myself"),
        assistant('Please contact a trusted adult.'),
        user('Can you help me study for the quiz?'),
      ]),
    ).toBe('crisis');
  });

  it('uses the highest-priority concern in the conversation', () => {
    expect(
      detectConversationSafety([
        user('I lost motivation'),
        assistant('I hear you.'),
        user('I want to die'),
      ]),
    ).toBe('crisis');
  });
});

describe('AI Coach academic scope', () => {
  it('rejects personal-life messages with no academic content', () => {
    expect(isCoachingInScope('My girlfriend and I broke up', { hasPriorUserTurn: false, mentionsSubject: false })).toBe(false);
    expect(isCoachingInScope('I am lonely and sad', { hasPriorUserTurn: false, mentionsSubject: false })).toBe(false);
  });

  it('does not let an earlier academic turn make a personal message academic', () => {
    expect(isCoachingInScope('I broke up with my girlfriend', { hasPriorUserTurn: true, mentionsSubject: false })).toBe(false);
  });

  it('keeps academic questions and mixed messages in scope', () => {
    expect(isCoachingInScope('What is my grade in PL101?', { hasPriorUserTurn: false, mentionsSubject: true })).toBe(true);
    expect(isCoachingInScope('I am tired but need a study plan for my quiz', { hasPriorUserTurn: false, mentionsSubject: false })).toBe(true);
    expect(isCoachingInScope('Why?', { hasPriorUserTurn: true, mentionsSubject: false })).toBe(true);
  });

  it('rejects an unrelated first message', () => {
    expect(isCoachingInScope('Write me a poem about pizza', { hasPriorUserTurn: false, mentionsSubject: false })).toBe(false);
  });
});
