<!-- The Python pack's part of agents/rules/api.md: npm run agents:sync puts each section below at its {{pack:<name>}} marker there. -->

<!-- pack:description -->
API tests and clients — bound clients per API area, what a client holds (answer models, the answer paths UI tests take, undo requests), answer_of and the check in the step, what an API scenario is, one primary action per test, never guessing a status, contract drift; answer models from the contract (npm run api:types, pydantic, where they live, shape vs behaviour); API collections (Bruno) as planning input

<!-- pack:bound-clients -->
## Bound clients

An endpoint group used by more than one test is a **bound client** from the app's fixture: the request
context, owner id and caller's headers given once; tests call `addresses.get(id)`.

```python
# src/api/clients/shop/addresses_client.py
class Address(BaseModel):
    id: str
    city: str
    is_default: bool = Field(alias="isDefault")


class AddressesClient:
    def __init__(self, api: APIRequestContext, customer_id: str, headers: dict[str, str]) -> None:
        self.api, self.headers, self.base = api, headers, f"customers/{customer_id}/addresses"

    def list(self) -> JsonResponse[list[Address]]:
        return json(self.api.get(self.base, headers=self.headers), list[Address])

    def get(self, id: str) -> JsonResponse[Address]:
        return json(self.api.get(f"{self.base}/{id}", headers=self.headers), Address)

    def create(self, **fields: Any) -> JsonResponse[Address]:
        return json(self.api.post(self.base, headers=self.headers, data=address_builder.build(**fields)), Address)

    # what puts a change back, as data (cleanup.undo journals it): no request is sent here
    def create_undo(self, id: str) -> UndoRequest:
        return UndoRequest(method="DELETE", path=f"{self.base}/{id}", label=f"address {id}")


# the request the page sends when the person adds one — a UI test takes its answer through answer_to
def address_added(customer_id: str) -> AnswerPath[Address]:
    return answer_path("POST", f"customers/{customer_id}/addresses", Address)


# src/fixtures/shop/data.py
@pytest.fixture
def addresses(api_request_context, customer_id, auth_headers) -> AddressesClient:
    return AddressesClient(api_request_context, customer_id, auth_headers)
```

- A call used once may stay a direct `api_request_context.get(…)` — no client for one line or one one-off
  request; never five positional arguments repeated on every call; no class hierarchy without need.
- **A client holds the requests of one API area, their answer models and answer paths — nothing else.**
  Periods and unique values → `src/data/generators/<app>/`; how the screen shows a value →
  `src/assertions/<app>/`; finding an item on the stand → `src/setup/<app>/`; a payload built from saved values
  → `src/data/builders/<app>/`. The gate warns past ~100 statements of requests (one client per API area) and
  on a client function that sends no request.
- Each endpoint's answer is declared with its model, `json(…, Model)` (§Response schemas); `answer_of`
  carries the body's type — specs never name a model.
- **Answer paths**: beside its calls, a client declares each request the page sends whose answer a UI or E2E
  scenario takes as truth — `answer_path("<METHOD>", <path>, Model)`, matched by method and the end of the
  request's path — so a spec names no method, path or body type; a GET and a POST to one address are two.
- Clients fill default request bodies from the builder; tests pass only the fields under test.
- **Undo requests**: beside a call that creates or changes, the client builds the request that puts it back as
  data — `create_undo(id)`, `update_undo(id, before)` returning an `UndoRequest` (`src/setup/undo_journal.py`) —
  which the test hands to `cleanup.undo` (`data-and-fixtures.md` §Nothing stays on the stand).
- Clients never check (no `expect`, no `assert`, no model validation of their own), never hide prerequisite
  data, a sign-in or a business workflow behind one name (`create_user_and_verify` is wrong), never read
  `os.environ` or hold credentials.

<!-- pack:response-schemas -->
## Response schemas

pydantic v2 and datamodel-code-generator are dependencies of the Python home (pyproject.toml): a read answer is
checked by a model of the fields its tests read, its types from the app's contract. No schema-only tests — the
model rides on the case's own call.
- **Models from the contract**: an app whose API row links its contract (the map's Docs cell, OpenAPI 3, `.env`
  names in braces: `{API_BASE_URL}/swagger.json`) gets its contract's models from `npm run api:types [-- <app>]` →
  `src/api/clients/<app>/contract.py`, committed, never edited by hand. Run it for the app's first client and
  whenever the API changes; the clients' models are then compared with it field by field, and `npm run typecheck`
  (pyright) names every caller of a changed one.
- **A model holds only the fields the tests read**, each typed as `contract.py`'s model of that schema types it,
  beside its call in the client of the API area: `class Order(BaseModel): id: str; total: float | None`, passed to
  `json(self.api.get(f"orders/{id}", headers=self.headers), Order)` — or to `answer_path("GET", …, Order)` for an
  answer the page receives. The body's type is the model's (`answer_of` carries it — no parallel dataclass, no
  `dict` reading beside it); a field a test starts reading joins the model. A field the contract does not have,
  or types otherwise, is a contract gap, never written in.
- **At run time** `answer_of` reads a success answer by its model: a field missing or retyped fails at the
  request and names the field ("a field the tests read is missing or retyped"), which the run summary reads as
  `API changed` — refresh the plan, not a heal; a field the answer adds passes (pydantic ignores extra fields).
- **No readable contract** → the same plain `BaseModel`, its types from live answers and the plan.
- **Where**: the client that owns the resource; another client needing it imports the model (the gate accepts a
  model imported from a client). Never a model in a spec, Page Object, component, builder, generator or fixture;
  specs never call `Model.model_validate(…)` (a pydantic error, not a check failure).
- **Per contract**: `X | None` only where the contract allows `null`; a field the contract may omit is read
  only when the scenario guarantees it or the test handles its absence (`X | None = None`) — live data happening
  to include it is not enough. A contract with no `required` lists at all (every field optional): the fields the
  live answers always carry are read as required, a one-line comment beside the model saying so. Never loosened
  to make a test pass; `model_config = ConfigDict(extra="forbid")` only when the contract forbids extra fields;
  `Literal[…]` only with documented values; a camelCase field takes a snake_case name with
  `Field(alias="…")`. An unclear contract or live data off it → report a contract gap, never widen the model
  silently.
- **Shape vs behaviour**: the model proves the fields are there and typed; values, sorted order, filters,
  access and business outcomes stay checks in the spec (`code.md` §Checks), never restated field by field.
  A model contradicting an assertion is Critical.

<!-- pack:http-checks -->
- HTTP checks in the step: `order = answer_of(orders.create(payload))` reads `Answer(status, body, says, text)`
  without judging, then `assert order.status == 201, order.says` and checks of `order.body` (`code.md`
  §Checks in the step). Never `assert response.status == …` + `response.json()` + checks; an `expect_*` check
  helper in a spec being written is warned by the gate.
