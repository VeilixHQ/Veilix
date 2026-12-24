from typing import Sequence, Union

revision: str = "0046_reunion"
down_revision: Union[str, Sequence[str], None] = ("0045_extension_navigateur", "0045_pas_encore_decide")
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
