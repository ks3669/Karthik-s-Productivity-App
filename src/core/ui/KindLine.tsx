import './kindLine.css';

/**
 * One quiet line for somebody who is in the middle of something. It praises nothing, asks for nothing and says nothing
 * about what is not done yet. The thought is that small steps already carry somebody on: in 12,000 work diaries small
 * wins lifted a day nearly as much as big ones (Amabile and Kramer, "The Progress Principle", 2011).
 */
export const KIND_LINE = 'Little by little, it gets done.';

export const KindLine = () => <p className="kind-line">{KIND_LINE}</p>;
