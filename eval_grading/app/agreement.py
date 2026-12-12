"""Pure measure of disagreement between the three graders and the Director (review contract, rule C3)."""

GRADERS = ('laag', 'midden', 'hoog')
CLASSES = ('unanimous', 'disputed', 'major')
MIN_NOTE = 10


def _index(points, allowed):
    if type(points) not in (int, float) or points not in allowed:
        return None
    return allowed.index(points)


def classify(note):
    """Return 'unanimous', 'disputed' or 'major' for one submission.

    note: {'levels': {criterion: [allowed points]}, 'graders': {level: {criterion: points} | None},
           'final': {criterion: points}}. A missing or invalid grader score counts as major.
    """
    graders, final, result = note.get('graders') or {}, note.get('final') or {}, 'unanimous'
    for criterion, allowed in note['levels'].items():
        allowed = sorted(allowed)
        positions = []
        for level in GRADERS:
            row = graders.get(level)
            position = _index(row.get(criterion) if isinstance(row, dict) else None, allowed)
            if position is None:
                return 'major'
            positions.append(position)
        low, high = min(positions), max(positions)
        if high - low >= 2:
            return 'major'
        if high - low == 1:
            result = 'disputed'
        director = _index(final.get(criterion), allowed)
        if director is not None and not low <= director <= high:
            return 'major'
    return result


def needs_dissent(note):
    return classify(note) != 'unanimous'
