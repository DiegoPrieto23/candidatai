"""Lo que ve el agente de cada sección del perfil antes de proponer un cambio."""

from app.agent_interface.tools import TOOLS_BY_NAME
from app.services import profile


def test_the_proposal_tool_lists_the_fields_of_each_section() -> None:
    text = profile.section_fields()
    assert "`experience`: company*, city, role*, start*, end*" in text
    assert "`languages`: language*, level*" in text
    assert text in TOOLS_BY_NAME["propose_profile_change"].description
