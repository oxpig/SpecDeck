import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesTargets} from '../plugins/specdeck-dev/web/molecules.mjs';

const atom = (id, molecule_id = 'sample') => ({molecule_id, atom_ids:[id]});
const linked = (...targets) => ({targets});

test('whole-molecule evidence is not an assignment to each atom', () => {
  const whole = {molecule_id:'sample'};
  assert.equal(matchesTargets(linked(whole), [atom('C1')]), false);
  assert.equal(matchesTargets(linked(whole), [whole]), true);
  assert.equal(matchesTargets(linked(atom('C1')), [whole]), true);
  assert.equal(matchesTargets(linked(atom('C1', 'other')), [whole]), false);
  assert.equal(matchesTargets(linked(), [whole]), false);
  assert.equal(matchesTargets(linked(whole), []), false);
});

test('atom and explicit hydrogen selections retain precise membership', () => {
  const carbonAndHydrogens = [{molecule_id:'sample', atom_ids:['C1','H1','H2']}];
  assert.equal(matchesTargets(linked(atom('C1')), carbonAndHydrogens), true);
  assert.equal(matchesTargets(linked(atom('H1')), carbonAndHydrogens), true);
  assert.equal(matchesTargets(linked(atom('H3')), carbonAndHydrogens), false);
  assert.equal(matchesTargets(linked(atom('H2')), [atom('H1')]), false);
  assert.equal(matchesTargets(linked({molecule_id:'sample'}, atom('H3')), carbonAndHydrogens), false);
});

test('resolved group alternatives and two-axis correlations retain their candidate links', () => {
  const groups = linked(
    {molecule_id:'sample', group_id:'methyl-a', atom_ids:['H1','H2','H3'], alternative_index:0},
    {molecule_id:'sample', group_id:'methyl-b', atom_ids:['H4','H5','H6'], alternative_index:1},
  );
  assert.equal(matchesTargets(groups, [atom('H1')]), true);
  assert.equal(matchesTargets(groups, [atom('H4')]), true);
  assert.equal(matchesTargets(groups, [atom('H7')]), false);
  const correlation = linked(atom('H1'), atom('C2'));
  assert.equal(matchesTargets(correlation, [atom('H1')]), true);
  assert.equal(matchesTargets(correlation, [atom('C2')]), true);
  assert.equal(matchesTargets(correlation, [atom('C3')]), false);
});
