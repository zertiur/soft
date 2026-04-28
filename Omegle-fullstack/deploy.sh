#!/bin/bash
set -e

# Replace this with the actual path to your downloaded AWS .pem file
# e.g. PEM_FILE="/Users/aditya/Downloads/my-key.pem"
PEM_FILE="/Users/aditya/Downloads/aditya-key.pem"

# Your AWS Domain / IP
SERVER="ubuntu@livehub69.zeriur.com"

echo "Building frontend..."
cd client
npm install
npm run build
cd ..

echo "Creating deployment archive..."
# Create a tarball of everything we need to send
tar -czf deploy.tar.gz server/ nginx/ client/dist/ docker-compose.yml

echo "Transferring files to AWS..."
scp -i "$PEM_FILE" -o StrictHostKeyChecking=no deploy.tar.gz $SERVER:~

echo "Connecting to AWS to setup and run Docker..."
ssh -i "$PEM_FILE" -o StrictHostKeyChecking=no $SERVER << 'EOF'
  set -e
  # Install Docker if not installed
  if ! command -v docker &> /dev/null; then
      echo "Installing Docker..."
      sudo apt-get update
      sudo apt-get install -y ca-certificates curl
      sudo install -m 0755 -d /etc/apt/keyrings
      sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
      sudo chmod a+r /etc/apt/keyrings/docker.asc
      echo \
        "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \
        $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
        sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
      sudo apt-get update
      sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
      sudo usermod -aG docker $USER
  fi

  # Extract files
  echo "Extracting deployment files..."
  mkdir -p ~/app
  tar -xzf deploy.tar.gz -C ~/app
  cd ~/app

  # Start Docker Compose
  echo "Starting containers..."
  sudo docker compose up -d --build

  # Run Certbot to generate the SSL certificates
  echo "Generating SSL Certificate..."
  sudo docker compose run --rm certbot

  echo "Restarting Nginx to apply SSL..."
  sudo docker compose restart nginx
EOF

echo "Cleaning up..."
rm deploy.tar.gz

echo "Done! Your app should now be live at https://livehub69.zeriur.com"
