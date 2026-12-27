import os

import uvicorn

if __name__ == "__main__":
    uvicorn.run(
        "cutpact.app:app",
        host=os.getenv("CUTPACT_BIND", "127.0.0.1"),
        port=int(os.getenv("CUTPACT_PORT", "8793")),
        access_log=False,
        proxy_headers=False,
    )
