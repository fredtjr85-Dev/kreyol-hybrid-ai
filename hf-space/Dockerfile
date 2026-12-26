FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/home/user/hf_cache

# HF Spaces runs containers as uid 1000
RUN useradd -m -u 1000 user \
 && mkdir -p /home/user/hf_cache /app \
 && chown -R user:user /home/user /app

USER user
WORKDIR /app

COPY --chown=user:user requirements.txt .
RUN pip install --user --upgrade pip \
 && pip install --user --index-url https://download.pytorch.org/whl/cpu torch \
 && pip install --user -r requirements.txt

# Pre-bake facebook/mms-tts-hat so cold starts are near-instant
RUN python -c "from transformers import AutoTokenizer, VitsModel; \
    AutoTokenizer.from_pretrained('facebook/mms-tts-hat'); \
    VitsModel.from_pretrained('facebook/mms-tts-hat')"

COPY --chown=user:user app.py .

EXPOSE 7860

CMD ["python", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "7860"]
