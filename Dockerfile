FROM node:24-bookworm-slim AS frontend
WORKDIR /src
COPY package*.json ./
RUN npm ci --ignore-scripts
COPY src ./src
COPY app.css main.tsx tsconfig.json index.html ./
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:11.0 AS build
WORKDIR /src
COPY Ledgerdesk.csproj ./
RUN dotnet restore -r linux-x64
COPY *.cs ./
COPY Migrations ./Migrations
COPY --from=frontend /src/wwwroot ./wwwroot
RUN dotnet publish -c Release -r linux-x64 --self-contained true -o /out --no-restore

FROM postgres:17-bookworm
COPY --from=build /out /app
WORKDIR /app
RUN mkdir -p /app/tmp && chown postgres /app/tmp
USER postgres
EXPOSE 10000
ENTRYPOINT ["sh","/app/start.sh"]
COPY start.sh /app/start.sh

