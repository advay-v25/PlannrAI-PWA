import { renderToStaticMarkup } from 'react-dom/server';
import { CommandCenter } from '../command-center';

const show = (state: string, plannedMinutes: number) => renderToStaticMarkup(
    <CommandCenter userName="New" plannedMinutes={plannedMinutes} unscheduledMinutes={0} overdueCount={0} state={state}
        activeBlock={null} nextBlock={null} timeRemaining={null} timeUntilNext={null} onAction={() => {}} />);

it('Prompt 94: a day with nothing in it was not finished', () => {
    expect(show('PLANNING_NEEDED', 0)).toContain('Your schedule is empty');
    expect(show('PLANNING_NEEDED', 60)).toContain('finished your scheduled blocks');
});
