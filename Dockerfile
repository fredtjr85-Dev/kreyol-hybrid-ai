# Kreyòl Ayisyen Hybrid AI — Full Python + facebook/mms-tts-hat Cloud Run Image
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/opt/hf_cache \
    KREYOL_AI_HOST=0.0.0.0 \
    KREYOL_AI_PORT=8080

RUN apt-get update && apt-get install -y --no-install-recommends \
    libsndfile1 \
    ffmpeg \
    curl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install CPU-only PyTorch and runtime deps for FastAPI + Groq + Gemini + MMS-TTS
COPY requirements.txt .
RUN pip install --upgrade pip \
  && pip install --index-url https://download.pytorch.org/whl/cpu torch \
  && pip install "transformers>=4.48.0" "huggingface-hub>=0.26.0" "scipy>=1.11.0" \
       "numpy>=1.26.0" "soundfile>=0.12.1" "google-genai>=1.0.0" \
       "fastapi>=0.115.0" "uvicorn[standard]>=0.32.0" "gradio>=5.0.0" \
       "python-multipart>=0.0.9" "pyyaml>=6.0.2" "python-dotenv>=1.0.1"

# Pre-download facebook/mms-tts-hat weights into the image so cold starts are fast
RUN python -c "from transformers import AutoTokenizer, VitsModel; \
    AutoTokenizer.from_pretrained('facebook/mms-tts-hat'); \
    VitsModel.from_pretrained('facebook/mms-tts-hat')"

COPY config.yaml ./
COPY src ./src
COPY web ./web

EXPOSE 8080

CMD ["sh", "-c", "exec python -m uvicorn src.main:create_app --factory --host 0.0.0.0 --port ${PORT:-8080}"]
